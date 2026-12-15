import { useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { FreightCalculatorPanel } from "../components/projects/FreightCalculatorPanel";
import { parseSwedishNumber } from "../lib/freightCalculator";

// Fristående räknesnurra i huvudmenyn: tom från start, ingen koppling till något projekt.
// Krankalkylatorn kan skicka hit ett lyft via ?lyft=<ton>&radie=<meter>.
export function FreightCalculatorPage() {
  const [params] = useSearchParams();
  const lift = useMemo(() => {
    const weightT = parseSwedishNumber(params.get("lyft") ?? "");
    const radiusM = parseSwedishNumber(params.get("radie") ?? "");
    return weightT && weightT > 0 && radiusM && radiusM > 0 ? { weightT, radiusM } : null;
  }, [params]);
  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div>
        <h2 className="text-xl font-semibold text-slate-800">Räknesnurra</h2>
        <p className="text-sm text-slate-500">
          Räkna på en transport utan att skapa ett projekt. Fyll i uppgifterna själv eller släpp ett LTC-blad. Resultatet uppdateras direkt.
        </p>
        {lift && (
          <p className="mt-2 rounded-lg border border-blue-100 bg-blue-50 px-3 py-2 text-xs text-blue-700">
            Lyftet från krankalkylatorn är förifyllt: {lift.weightT} ton på {lift.radiusM} m.
          </p>
        )}
      </div>
      <FreightCalculatorPanel key={lift ? `${lift.weightT}-${lift.radiusM}` : "empty"} initialLift={lift} />
    </div>
  );
}
