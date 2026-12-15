import { AlertTriangle, CheckCircle2, Info, OctagonAlert } from "lucide-react";
import type { CalcIssue, FreightCalculationInput, FreightCalculationResult, FreightCalculatorConfig } from "../../lib/freightCalculator";

export function money(value: number) {
  return `${Math.round(value).toLocaleString("sv-SE")} kr`;
}

function kg(value: number) {
  return `${Math.round(value).toLocaleString("sv-SE")} kg`;
}

/** Varför följebil, VTL, dispens och vägrekning behövs, i klartext. */
export function explainRequirements(input: FreightCalculationInput, result: FreightCalculationResult, config: FreightCalculatorConfig): Array<{ label: string; reason: string }> {
  const out: Array<{ label: string; reason: string }> = [];
  const category = result.selectedCategory;
  if (result.requirements.followVehicle) {
    const reasons: string[] = [];
    if (input.widthMm > config.followVehicleWidthMm) reasons.push(`bredden ${input.widthMm} mm är över ${config.followVehicleWidthMm} mm`);
    if (input.weightKg + 2000 > config.followVehicleWeightKg) reasons.push(`vikten ${kg(input.weightKg)} (+2 000 kg) är över ${kg(config.followVehicleWeightKg)}`);
    out.push({ label: "Följebil", reason: reasons.join(" och ") || "krävs enligt reglerna" });
  }
  if (result.requirements.vtl) {
    const reasons: string[] = [];
    if (input.widthMm > config.vtlWidthMm) reasons.push(`bredden ${input.widthMm} mm är över ${config.vtlWidthMm} mm`);
    if (category?.vtlWeightThresholdKg && input.weightKg + category.weightBufferKg > category.vtlWeightThresholdKg) {
      reasons.push(`vikten ${kg(input.weightKg + category.weightBufferKg)} (inkl. buffert) är över ${kg(category.vtlWeightThresholdKg)} för ${category.name}`);
    }
    out.push({ label: "VTL", reason: reasons.join(" och ") || "krävs enligt reglerna" });
  }
  if (result.requirements.permit && category) {
    const reasons: string[] = [];
    if (category.permitWidthMm !== null && input.widthMm > category.permitWidthMm) reasons.push(`bredden ${input.widthMm} mm är över ${category.permitWidthMm} mm`);
    if (category.permitWeightKg !== null && input.weightKg > category.permitWeightKg) reasons.push(`vikten ${kg(input.weightKg)} är över ${kg(category.permitWeightKg)}`);
    out.push({ label: "Dispens", reason: reasons.join(" och ") });
  }
  if (result.requirements.routeCheck && category) {
    const reasons: string[] = [];
    if (category.routeHeightMm !== null && input.heightMm > category.routeHeightMm) reasons.push(`höjden ${input.heightMm} mm är över ${category.routeHeightMm} mm`);
    if (category.routeWidthMm !== null && input.widthMm > category.routeWidthMm) reasons.push(`bredden ${input.widthMm} mm är över ${category.routeWidthMm} mm`);
    out.push({ label: "Vägrekning", reason: reasons.join(" och ") });
  }
  return out;
}

const ISSUE_STYLE: Record<CalcIssue["severity"], { box: string; icon: typeof Info }> = {
  error: { box: "border-red-200 bg-red-50 text-red-800", icon: OctagonAlert },
  warning: { box: "border-amber-200 bg-amber-50 text-amber-800", icon: AlertTriangle },
  info: { box: "border-slate-200 bg-slate-50 text-slate-600", icon: Info },
};

export function IssueList({ issues }: { issues: CalcIssue[] }) {
  if (issues.length === 0) return null;
  const order = { error: 0, warning: 1, info: 2 } as const;
  return (
    <ul className="space-y-1.5" aria-label="Varningar och upplysningar">
      {[...issues].sort((a, b) => order[a.severity] - order[b.severity]).map((issue) => {
        const { box, icon: Icon } = ISSUE_STYLE[issue.severity];
        return (
          <li key={issue.code + issue.message} className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${box}`}>
            <Icon size={14} className="mt-0.5 shrink-0" />
            <span>{issue.message}</span>
          </li>
        );
      })}
    </ul>
  );
}

export function StatusBadge({ result }: { result: FreightCalculationResult }) {
  if (!result.selectedCategory) return <span className="inline-flex items-center gap-1 rounded-full bg-red-500/20 px-2.5 py-1 text-xs font-medium text-red-100"><OctagonAlert size={12} /> Ingen transport möjlig</span>;
  if (!result.complete) return <span className="inline-flex items-center gap-1 rounded-full bg-amber-400/20 px-2.5 py-1 text-xs font-medium text-amber-100"><AlertTriangle size={12} /> Kräver manuell bedömning</span>;
  return <span className="inline-flex items-center gap-1 rounded-full bg-emerald-400/20 px-2.5 py-1 text-xs font-medium text-emerald-100"><CheckCircle2 size={12} /> Komplett uppskattning</span>;
}

/** Sammanfattning överst: totalpris, ekipage och status. */
export function ResultHeader({ result, awaitingInput = false }: { result: FreightCalculationResult; awaitingInput?: boolean }) {
  if (awaitingInput) {
    return (
      <div className="rounded-xl bg-navy-900 p-5 text-white shadow-sm">
        <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-1 text-xs font-medium text-white/80">Väntar på uppgifter</span>
        <div className="mt-3 text-2xl font-semibold text-white/90">Fyll i vikt och mått</div>
        <div className="mt-1 text-xs text-white/60">Priset räknas ut direkt när lastens vikt, längd, bredd och höjd är ifyllda.</div>
      </div>
    );
  }
  return (
    <div className="rounded-xl bg-navy-900 p-5 text-white shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <StatusBadge result={result} />
        <span className="text-[11px] uppercase tracking-wider text-white/50">exkl. moms</span>
      </div>
      <div className="mt-3 text-4xl font-semibold tabular-nums tracking-tight">
        {result.selectedCategory ? money(result.total) : "–"}
      </div>
      {!result.complete && result.selectedCategory && <div className="mt-1 text-xs text-amber-200">Delsumma. Posterna som kräver bedömning saknas.</div>}
      {result.selectedCategory && (
        <div className="mt-4 flex items-center gap-3 border-t border-white/10 pt-4">
          {result.selectedCategory.image && <img src={result.selectedCategory.image} alt="" className="h-12 w-20 rounded bg-white object-contain p-0.5" />}
          <div className="min-w-0 text-sm">
            <div className="truncate font-medium">Kategori {result.selectedCategory.id} · {result.selectedCategory.name}</div>
            <div className="truncate text-xs text-white/60">
              {[result.requirements.followVehicle && "Följebil", result.requirements.vtl && "VTL", result.requirements.permit && "Dispens", result.requirements.routeCheck && "Vägrekning", result.effectiveCrane && `Mobilkran ${result.effectiveCrane.label}`].filter(Boolean).join(" · ") || "Inga extra krav"}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function Breakdown({ result, showCosts }: { result: FreightCalculationResult; showCosts: boolean }) {
  if (result.lines.length === 0) return <p className="text-sm text-slate-500">Inga poster ännu.</p>;
  return (
    <div className="overflow-hidden rounded-lg border border-border">
      <table className="w-full text-sm">
        <thead className="bg-slate-50 text-xs text-slate-500">
          <tr>
            <th className="px-3 py-2 text-left font-medium">Post</th>
            {showCosts && <th className="px-3 py-2 text-right font-medium">Kostnad</th>}
            <th className="px-3 py-2 text-right font-medium">Pris</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {result.lines.map((line) => (
            <tr key={line.label}>
              <td className="px-3 py-2 text-slate-700">{line.label}</td>
              {showCosts && <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-slate-500">{money(line.cost ?? 0)}</td>}
              <td className="whitespace-nowrap px-3 py-2 text-right font-medium tabular-nums text-slate-900">{money(line.amount)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot className="border-t border-border bg-slate-50 text-sm font-semibold">
          <tr>
            <td className="px-3 py-2.5 text-slate-900">Summa</td>
            {showCosts && <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums text-slate-600">{money(result.costTotal)}</td>}
            <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums text-slate-900">{money(result.total)}</td>
          </tr>
          {showCosts && (
            <tr className="text-xs font-normal text-slate-500">
              <td className="px-3 pb-2" colSpan={2}>Vinst {money(result.profit)}</td>
              <td className="px-3 pb-2 text-right">Marginal {result.marginPercent === null ? "–" : `${result.marginPercent.toFixed(1).replace(".", ",")} %`}</td>
            </tr>
          )}
        </tfoot>
      </table>
    </div>
  );
}

/** Alla möjliga ekipage med fullständigt totalpris. Klick väljer ekipaget. */
export function VehicleAlternatives({
  result,
  selectedCategoryId,
  onPick,
}: {
  result: FreightCalculationResult;
  selectedCategoryId: string;
  onPick: (categoryId: string) => void;
}) {
  const possible = result.vehicleCandidates.filter((candidate) => candidate.possible && candidate.total !== null).sort((a, b) => (a.total as number) - (b.total as number));
  const impossible = result.vehicleCandidates.filter((candidate) => !candidate.possible);
  if (possible.length === 0 && impossible.length === 0) return null;
  const cheapest = possible[0]?.total ?? 0;
  const manual = Boolean(selectedCategoryId);
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <h4 className="text-sm font-semibold text-slate-700">Ekipage</h4>
        {manual ? (
          <button type="button" className="text-xs font-medium text-primary underline" onClick={() => onPick("")}>Välj automatiskt</button>
        ) : (
          <span className="text-xs text-slate-400">Automatiskt val: lägsta totalpris</span>
        )}
      </div>
      <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border">
        {possible.map((candidate) => {
          const active = candidate.category.id === result.selectedCategory?.id;
          const diff = (candidate.total as number) - cheapest;
          return (
            <li key={candidate.category.id}>
              <button
                type="button"
                onClick={() => onPick(String(candidate.category.id))}
                aria-pressed={active}
                className={`flex w-full items-center gap-3 px-3 py-2 text-left text-sm transition-colors ${active ? "bg-orange-50" : "hover:bg-slate-50"}`}
              >
                <span className={`h-2.5 w-2.5 shrink-0 rounded-full border ${active ? "border-orange-500 bg-orange-500" : "border-slate-300"}`} />
                <span className="min-w-0 flex-1 truncate text-slate-700">{candidate.category.id}. {candidate.category.name}</span>
                <span className="w-16 text-right text-xs tabular-nums text-slate-400">{diff === 0 ? "lägst" : `+${money(diff)}`}</span>
                <span className="w-24 text-right font-medium tabular-nums text-slate-900">{money(candidate.total as number)}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {impossible.length > 0 && (
        <details className="text-xs text-slate-500">
          <summary className="cursor-pointer select-none">{impossible.length} ekipage kan inte användas</summary>
          <ul className="mt-1 space-y-0.5 pl-4">
            {impossible.map((candidate) => (
              <li key={candidate.category.id}>{candidate.category.id}. {candidate.category.name} – {candidate.reason} räcker inte</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
