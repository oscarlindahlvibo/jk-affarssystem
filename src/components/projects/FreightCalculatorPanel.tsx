import { useMemo, useState } from "react";
import { Calculator, Map as MapIcon, Save } from "lucide-react";
import { useStore } from "../../data/store";
import { calculateFreight, type FreightCalculationInput } from "../../lib/freightCalculator";
import { createFreightQuotePdf } from "../../lib/freightQuotePdf";
import { isCentralDriveEnabled, uploadCentralDriveFile } from "../../lib/centralDrive";
import { isSupabaseConfigured } from "../../lib/supabase";
import { useAuth } from "../../lib/auth";
import type { Project } from "../../types";
import { Button } from "../ui/Button";
import { Field, inputClass } from "../ui/Field";
import { Panel } from "../ui/Panel";
import { LtcDropZone, type CalcCargo } from "../calculator/LtcDropZone";
import { NordicZoneMap } from "../calculator/NordicZoneMap";

function toNumber(value: string): number {
  const parsed = Number(value.replace(",", "."));
  return Number.isFinite(parsed) ? parsed : 0;
}

function money(value: number) {
  return `${Math.round(value).toLocaleString("sv-SE")} kr`;
}

function quantity(value: number | null | undefined) {
  return value && value > 0 ? value : 1;
}

export function FreightCalculatorPanel({
  project,
  canApplyToFinance = false,
  allowAi = true,
}: {
  /** Utan projekt är räknesnurran tom och allt fylls i manuellt (eller via ett släppt LTC-blad). */
  project?: Project;
  canApplyToFinance?: boolean;
  allowAi?: boolean;
}) {
  const { freightCalculatorConfig, updateProjectFinance, addDocument, waitForPendingMutations } = useStore();
  const { currentProfile } = useAuth();
  const [quoteStatus, setQuoteStatus] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [savingQuote, setSavingQuote] = useState(false);
  const [manualCargo, setManualCargo] = useState<CalcCargo[]>([]);
  const [sourceName, setSourceName] = useState<string | null>(null);
  const [showMap, setShowMap] = useState(false);
  const [zoneId, setZoneId] = useState("");
  const [liftRadiusM, setLiftRadiusM] = useState(10);
  const projectCargo = project?.cargo_items;
  const cargoItems: CalcCargo[] = useMemo(
    () => (project ? (projectCargo ?? []).map((cargo, index) => ({ id: cargo.id ?? String(index), description: cargo.description, quantity: cargo.quantity ?? null, length_m: cargo.length_m ?? null, width_m: cargo.width_m ?? null, height_m: cargo.height_m ?? null, weight_ton: cargo.weight_ton ?? null })) : manualCargo),
    [project, projectCargo, manualCargo]
  );
  const [calculationMode, setCalculationMode] = useState<"selected" | "all">("selected");
  const [cargoIndex, setCargoIndex] = useState(0);
  const selectedCargo = cargoItems[cargoIndex] ?? cargoItems[0];
  const [distanceKm, setDistanceKm] = useState(project ? (project.route_distance_km?.toString() ?? "270") : "");
  const [selectedCategoryId, setSelectedCategoryId] = useState("");
  const [inputOverrides, setInputOverrides] = useState({
    weightKg: "",
    lengthMm: "",
    widthMm: "",
    heightMm: "",
  });
  const [options, setOptions] = useState({
    includeCrane: true,
    cityVtlMobileCrane: false,
    siteInspection: true,
    siteDelivery: true,
    establishmentNorth: false,
  });

  const defaultInput = useMemo(() => {
    if (calculationMode === "all") {
      return cargoItems.reduce(
        (acc, cargo) => ({
          weightKg: acc.weightKg + (cargo.weight_ton ? cargo.weight_ton * 1000 * quantity(cargo.quantity) : 0),
          lengthMm: Math.max(acc.lengthMm, cargo.length_m ? cargo.length_m * 1000 : 0),
          widthMm: Math.max(acc.widthMm, cargo.width_m ? cargo.width_m * 1000 : 0),
          heightMm: Math.max(acc.heightMm, cargo.height_m ? cargo.height_m * 1000 : 0),
        }),
        { weightKg: 0, lengthMm: 0, widthMm: 0, heightMm: 0 }
      );
    }

    return {
      weightKg: selectedCargo?.weight_ton ? selectedCargo.weight_ton * 1000 * quantity(selectedCargo.quantity) : 0,
      lengthMm: selectedCargo?.length_m ? selectedCargo.length_m * 1000 : 0,
      widthMm: selectedCargo?.width_m ? selectedCargo.width_m * 1000 : 0,
      heightMm: selectedCargo?.height_m ? selectedCargo.height_m * 1000 : 0,
    };
  }, [calculationMode, cargoItems, selectedCargo]);

  const input: FreightCalculationInput = useMemo(
    () => ({
      distanceKm: toNumber(distanceKm),
      weightKg: inputOverrides.weightKg ? toNumber(inputOverrides.weightKg) : defaultInput.weightKg,
      lengthMm: inputOverrides.lengthMm ? toNumber(inputOverrides.lengthMm) : defaultInput.lengthMm,
      widthMm: inputOverrides.widthMm ? toNumber(inputOverrides.widthMm) : defaultInput.widthMm,
      heightMm: inputOverrides.heightMm ? toNumber(inputOverrides.heightMm) : defaultInput.heightMm,
      selectedCategoryId: selectedCategoryId ? Number(selectedCategoryId) : null,
      zoneId: zoneId || null,
      liftRadiusM,
      ...options,
    }),
    [defaultInput, distanceKm, inputOverrides, options, selectedCategoryId, zoneId, liftRadiusM]
  );

  const result = useMemo(() => calculateFreight(input, freightCalculatorConfig), [input, freightCalculatorConfig]);

  // Sätter priset och sparar en prisspecifikation (PDF) i projektets dokument.
  async function applyAsQuote() {
    if (!project || savingQuote) return;
    setSavingQuote(true);
    setQuoteStatus(null);
    updateProjectFinance(project.id, { price: Math.round(result.total) });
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
        throw new Error("Google Drive är inte aktiverat, så PDF:en kan inte sparas. Priset är ändå satt.");
      } else {
        fileUrl = URL.createObjectURL(file);
      }
      addDocument(project.id, {
        file_name: fileName,
        file_type: "pdf",
        category: "Offert",
        storage_path: storagePath,
        file_url: fileUrl,
        file_size: file.size,
        drive_file_id: driveFileId,
        uploaded_at: now.toISOString(),
        uploaded_by: currentProfile?.full_name ?? "Okänd",
        visibility: "internal",
        comment: "Skapad från räknesnurran.",
      });
      await waitForPendingMutations();
      setQuoteStatus({ kind: "ok", text: `Priset är satt och ${fileName} sparades i projektets dokument.` });
    } catch (error) {
      setQuoteStatus({ kind: "error", text: error instanceof Error ? error.message : "PDF:en kunde inte sparas. Priset är ändå satt." });
    } finally {
      setSavingQuote(false);
    }
  }

  return (
    <Panel title="Räknesnurra" collapsible={Boolean(project)} defaultOpen={false} storageKey="project-freight-calculator">
      <div className="space-y-4">
        {!project && (
          <LtcDropZone
            allowAi={allowAi}
            onCargo={(cargo, name) => {
              setManualCargo(cargo);
              setSourceName(name);
              setCargoIndex(0);
              setCalculationMode(cargo.length > 1 ? "all" : "selected");
              setInputOverrides({ weightKg: "", lengthMm: "", widthMm: "", heightMm: "" });
              setSelectedCategoryId("");
            }}
          />
        )}
        {sourceName && !project && <p className="text-xs text-slate-500">Godsrader från {sourceName}. Du kan ändra vikt och mått nedan.</p>}
        {(
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {cargoItems.length > 1 && (
                <Field label="Beräkningsläge">
                  <select
                    className={inputClass}
                    value={calculationMode}
                    onChange={(e) => {
                      setCalculationMode(e.target.value as "selected" | "all");
                      setInputOverrides({ weightKg: "", lengthMm: "", widthMm: "", heightMm: "" });
                      setSelectedCategoryId("");
                    }}
                  >
                    <option value="selected">Vald godsrad</option>
                    <option value="all">Alla godsrader som samlad last</option>
                  </select>
                </Field>
              )}
              {cargoItems.length > 0 && <Field label="Godsrad">
                {calculationMode === "selected" ? (
                  <select
                    className={inputClass}
                    value={cargoIndex}
                    onChange={(e) => {
                      setCargoIndex(Number(e.target.value));
                      setInputOverrides({ weightKg: "", lengthMm: "", widthMm: "", heightMm: "" });
                      setSelectedCategoryId("");
                    }}
                  >
                    {cargoItems.map((cargo, index) => (
                      <option key={cargo.id ?? index} value={index}>
                        {index + 1}. {cargo.description}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className={`${inputClass} flex items-center text-slate-600`}>{cargoItems.length} godsrader summeras</div>
                )}
              </Field>}
              <Field label="Avstånd">
                <div className="flex items-center gap-2">
                  <input inputMode="decimal" className={inputClass} value={distanceKm} onChange={(e) => setDistanceKm(e.target.value)} />
                  <span className="text-xs text-slate-500">km</span>
                </div>
                {project?.route_distance_km && (
                  <p className="mt-1 text-xs text-slate-500">
                    Hämtat från projektets beräknade transportsträcka. Kan justeras manuellt här.
                  </p>
                )}
              </Field>
            </div>
            {calculationMode === "all" && (
              <div className="rounded-lg border border-blue-100 bg-blue-50 px-3 py-2 text-xs text-blue-700">
                Räknesnurran behandlar godsraderna som en samlad last: vikten summeras och största längd, bredd och höjd styr fordonskategori, krav och tillägg.
                Om kollin kräver separata transporter bör de kalkyleras separat.
              </div>
            )}

            <Field label="Fordonskategori">
              <select className={inputClass} value={selectedCategoryId} onChange={(e) => setSelectedCategoryId(e.target.value)}>
                <option value="">Automatisk rekommendation (lägsta möjliga pris)</option>
                {result.vehicleCandidates.map((candidate) => (
                  <option key={candidate.category.id} value={candidate.category.id}>
                    Kategori {candidate.category.id} · {candidate.category.name}
                    {candidate.possible ? "" : ` - ej möjlig (${candidate.reason})`}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-xs text-slate-500">
                Rekommendationen väljer billigaste möjliga ekipage. Välj manuellt om du vill använda en större möjlig transport.
              </p>
            </Field>
            {result.categoryOverrideWarning && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-700">
                {result.categoryOverrideWarning}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Field label="Vikt">
                <input inputMode="decimal" className={inputClass} value={inputOverrides.weightKg || defaultInput.weightKg || ""} onChange={(e) => setInputOverrides((prev) => ({ ...prev, weightKg: e.target.value }))} />
              </Field>
              <Field label="Längd">
                <input inputMode="decimal" className={inputClass} value={inputOverrides.lengthMm || defaultInput.lengthMm || ""} onChange={(e) => setInputOverrides((prev) => ({ ...prev, lengthMm: e.target.value }))} />
              </Field>
              <Field label="Bredd">
                <input inputMode="decimal" className={inputClass} value={inputOverrides.widthMm || defaultInput.widthMm || ""} onChange={(e) => setInputOverrides((prev) => ({ ...prev, widthMm: e.target.value }))} />
              </Field>
              <Field label="Höjd">
                <input inputMode="decimal" className={inputClass} value={inputOverrides.heightMm || defaultInput.heightMm || ""} onChange={(e) => setInputOverrides((prev) => ({ ...prev, heightMm: e.target.value }))} />
              </Field>
            </div>
            <div className="-mt-2 text-xs text-slate-400">Mått anges i mm och vikt i kg. Projektets godsrad fyller i värden automatiskt.</div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {[
                ["includeCrane", "Ta med mobilkran/lossning"],
                ["cityVtlMobileCrane", "VTL mobilkran storstad"],
                ["siteInspection", "Besiktning av site"],
                ["siteDelivery", "Leverans på site"],
                ["establishmentNorth", "Etablering norr"],
              ].map(([key, label]) => (
                <label key={key} className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    checked={options[key as keyof typeof options]}
                    onChange={(e) => setOptions((prev) => ({ ...prev, [key]: e.target.checked }))}
                  />
                  {label}
                </label>
              ))}
            </div>

            {options.includeCrane && (
              <div className="rounded-lg border border-border p-3">
                <div className="flex items-center justify-between text-sm">
                  <label htmlFor="lift-radius" className="font-medium text-slate-700">Lyftradie</label>
                  <span className="font-semibold text-slate-900">{liftRadiusM} m</span>
                </div>
                <input id="lift-radius" type="range" min={10} max={25} step={1} value={liftRadiusM} onChange={(e) => setLiftRadiusM(Number(e.target.value))} className="mt-2 w-full accent-orange-500" />
                <div className="mt-1 flex justify-between text-xs text-slate-400"><span>10 m (ingår)</span><span>25 m</span></div>
                <p className="mt-1 text-xs text-slate-500">
                  Grundkostnaden för mobilkran räknas på 10 meters lyftradie. Längre radie kan kräva större kran och läggs på som tillägg.
                </p>
                {result.radiusInfo?.warning && <p className="mt-1 text-xs text-amber-700">{result.radiusInfo.warning}</p>}
                {result.radiusInfo && !result.radiusInfo.warning && !result.radiusInfo.extraCraneLabel && (
                  <p className="mt-1 text-xs text-slate-500">Vald kran räcker även på {liftRadiusM} m, inget tillägg.</p>
                )}
              </div>
            )}

            <div className="space-y-2 rounded-lg border border-border p-3">
              <div className="flex flex-wrap items-end gap-3">
                <div className="min-w-[14rem] flex-1">
                  <Field label="Leverans utanför Sverige">
                    <select className={inputClass} value={zoneId} onChange={(e) => setZoneId(e.target.value)}>
                      <option value="">Sverige (inget tillägg)</option>
                      {(["Sverige", "Danmark", "Finland", "Norge"] as const).map((country) => {
                        const zones = freightCalculatorConfig.zones.filter((zone) => zone.country === country);
                        if (zones.length === 0) return null;
                        return (
                          <optgroup key={country} label={country}>
                            {zones.map((zone) => (
                              <option key={zone.id} value={zone.id}>{zone.name}{zone.cost === null ? " (pris saknas)" : ""}</option>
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
              {showMap && (
                <NordicZoneMap zones={freightCalculatorConfig.zones} selectedId={zoneId || null} onSelect={(id) => setZoneId(id ?? "")} />
              )}
              {result.zoneWarning && <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">{result.zoneWarning}</div>}
            </div>

            {result.warning ? (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{result.warning}</div>
            ) : (
              <div className="rounded-lg border border-border">
                <div className="flex items-center gap-3 border-b border-border p-3">
                  {result.selectedCategory?.image && (
                    <img src={result.selectedCategory.image} alt="" className="h-16 w-28 rounded bg-white object-contain" />
                  )}
                  <div>
                    <div className="flex items-center gap-1 text-xs font-medium uppercase tracking-wide text-slate-400">
                      <Calculator size={13} /> Vald fordonskategori
                    </div>
                    <div className="font-semibold text-slate-800">
                      Kategori {result.selectedCategory?.id} · {result.selectedCategory?.name}
                    </div>
                    <div className="text-xs text-slate-500">
                      {result.requirements.followVehicle && "Följebil · "}
                      {result.requirements.vtl && "VTL · "}
                      {result.requirements.permit && "Dispens · "}
                      {result.requirements.routeCheck && "Vägrekning · "}
                      {result.crane ? `Mobilkran ${result.crane.crane}` : ""}
                    </div>
                  </div>
                </div>
                <div className="divide-y divide-border">
                  {result.lines.map((line) => (
                    <div key={line.label} className="flex items-center justify-between px-3 py-2 text-sm">
                      <span className="text-slate-600">{line.label}</span>
                      <span className="font-medium text-slate-800">{money(line.amount)}</span>
                    </div>
                  ))}
                  <div className="flex items-center justify-between bg-slate-50 px-3 py-3 text-sm font-semibold text-slate-900">
                    <span>Total beräknad kostnad</span>
                    <span>{money(result.total)}</span>
                  </div>
                </div>
              </div>
            )}

            {project && canApplyToFinance && !result.warning && (
              <div className="flex flex-col items-end gap-2">
                <Button type="button" variant="secondary" disabled={savingQuote} onClick={() => void applyAsQuote()}>
                  <Save size={14} /> {savingQuote ? "Sparar…" : "Använd som pris/offert"}
                </Button>
                <p className="text-xs text-slate-500">Sätter priset och sparar en prisspecifikation (PDF) i projektets dokument.</p>
                {quoteStatus && (
                  <p className={`text-xs ${quoteStatus.kind === "ok" ? "text-green-700" : "text-red-600"}`}>{quoteStatus.text}</p>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </Panel>
  );
}
