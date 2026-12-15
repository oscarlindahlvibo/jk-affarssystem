import type { FreightCalculationResult, FreightLineCode } from "./freightCalculator";
import type { QuoteCategory, QuoteLine } from "./projectQuote";

const CATEGORY_BY_CODE: Record<FreightLineCode, QuoteCategory> = {
  transport: "Transport",
  followVehicle: "Följebil",
  vtl: "VTL",
  cityVtl: "VTL",
  routeCheck: "Rekning",
  crane: "Avlyft",
  craneUpgrade: "Avlyft",
  establishment: "Avlyft",
  siteInspection: "Övriga kostnader",
  siteDelivery: "Övriga kostnader",
  permit: "Övriga kostnader",
  zone: "Övriga kostnader",
};

/** Id-prefix som markerar offertrader som skapats från räknesnurran, så att en ny överföring ersätter dem i stället för att dubblera. */
export const CALCULATOR_QUOTE_PREFIX = "raknesnurra:";

/** Gör om räknesnurrans rader till offertrader (kostnad och utpris per kategori). */
export function freightResultToQuoteLines(result: FreightCalculationResult): QuoteLine[] {
  const groups = new Map<QuoteCategory, { labels: string[]; cost: number; price: number }>();
  for (const line of result.lines) {
    const category = line.code ? CATEGORY_BY_CODE[line.code] : "Övriga kostnader";
    const group = groups.get(category) ?? { labels: [], cost: 0, price: 0 };
    group.labels.push(line.label);
    group.cost += line.cost ?? 0;
    group.price += line.amount;
    groups.set(category, group);
  }
  return [...groups.entries()].map(([category, group]) => ({
    id: `${CALCULATOR_QUOTE_PREFIX}${category}`,
    category,
    description: group.labels.join("; "),
    cost: group.cost,
    price: group.price,
  }));
}

/** Lägger in beräkningens rader i ett offertunderlag. Tidigare rader från räknesnurran ersätts; manuella rader rörs inte. */
export function mergeCalculatorIntoQuote(existing: QuoteLine[], fromCalculator: QuoteLine[]): QuoteLine[] {
  const manual = existing.filter((line) => !line.id.startsWith(CALCULATOR_QUOTE_PREFIX));
  // Tomma standardrader (utan text eller belopp) tas bort så att de inte hamnar bredvid de ifyllda.
  const kept = manual.filter((line) => line.description.trim() !== "" || line.cost !== null || line.price !== null);
  return [...fromCalculator, ...kept];
}
