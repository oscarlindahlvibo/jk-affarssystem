import { describe, expect, it } from "vitest";
import { calculateFreight, DEFAULT_FREIGHT_CALCULATOR_CONFIG } from "./freightCalculator";
import { buildCustomerSummary } from "./savedFreightCalcs";

describe("kundsäker sammanfattning", () => {
  const result = calculateFreight(
    { distanceKm: 300, weightKg: 12000, lengthMm: 8000, widthMm: 2600, heightMm: 3200, includeCrane: true, cityVtlMobileCrane: false, siteInspection: true, siteDelivery: false, establishmentNorth: false },
    DEFAULT_FREIGHT_CALCULATOR_CONFIG
  );
  it("innehåller utpriser men aldrig kostnad, vinst eller marginal", () => {
    const summary = buildCustomerSummary(result, 300);
    const json = JSON.stringify(summary);
    expect(summary.total).toBe(result.total);
    expect(summary.lines.reduce((sum, line) => sum + line.amount, 0)).toBe(result.total);
    expect(json).not.toMatch(/cost|profit|margin|vinst|marginal/i);
    expect(Object.keys(summary.lines[0])).toEqual(["label", "amount"]);
  });
});
