import { FreightCalculatorPanel } from "../components/projects/FreightCalculatorPanel";

// Fristående räknesnurra i huvudmenyn: tom från start, ingen koppling till något projekt.
export function FreightCalculatorPage() {
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div>
        <h2 className="text-xl font-semibold text-slate-800">Räknesnurra</h2>
        <p className="text-sm text-slate-500">
          Räkna på en transport utan att skapa ett projekt. Fyll i uppgifterna själv eller släpp ett LTC-blad.
        </p>
      </div>
      <FreightCalculatorPanel />
    </div>
  );
}
