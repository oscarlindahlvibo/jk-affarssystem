import { describe, expect, it } from "vitest";
import {
  calculateFreight,
  craneRangeLabel,
  DEFAULT_FREIGHT_CALCULATOR_CONFIG as CONFIG,
  normalizeFreightConfig,
  type FreightCalculationInput,
} from "./freightCalculator";

const base: FreightCalculationInput = {
  distanceKm: 300, weightKg: 12000, lengthMm: 8000, widthMm: 2600, heightMm: 3200, selectedCategoryId: null,
  includeCrane: false, cityVtlMobileCrane: false, siteInspection: false, siteDelivery: false, establishmentNorth: false, zoneId: null,
};

describe("räknesnurra: zoner", () => {
  it("lägger till zonens tillägg som egen rad", () => {
    const without = calculateFreight(base, CONFIG);
    const withDk = calculateFreight({ ...base, zoneId: "dk-sjalland" }, CONFIG);
    expect(withDk.total - without.total).toBe(2500);
    expect(withDk.lines.at(-1)?.label).toBe("Leverans Danmark, Själland");
  });

  it("varnar när zonens pris saknas och räknar inte med den", () => {
    const result = calculateFreight({ ...base, zoneId: "no-2" }, CONFIG);
    expect(result.zoneWarning).toContain("Zon 2");
    expect(result.total).toBe(calculateFreight(base, CONFIG).total);
  });
});

describe("räknesnurra: egna fordonskategorier", () => {
  it("en ny fordonskategori kan väljas och en tjänst blir aldrig ekipage", () => {
    const config = {
      ...CONFIG,
      categories: [
        ...CONFIG.categories,
        { ...CONFIG.categories[0], id: 12, name: "Special", kind: "vehicle" as const, wideLoadSurcharge: false, pricePer10Km: 1, fixedUnder200Km: 1, fixedSurcharge: 0 },
      ],
    };
    const result = calculateFreight({ ...base, selectedCategoryId: 12 }, config);
    expect(result.selectedCategory?.id).toBe(12);
    expect(result.vehicleCandidates.some((c) => c.category.id === 10 || c.category.id === 11)).toBe(false);
  });
});

describe("normalizeFreightConfig", () => {
  it("flyttar gamla Danmark-priser till zoner", () => {
    const old = { ...CONFIG, zones: undefined, extraCosts: { ...CONFIG.extraCosts, denmarkZealand: 3000, denmarkJutlandFunen: 6000 } };
    const config = normalizeFreightConfig(old);
    expect(config.zones.find((z) => z.id === "dk-sjalland")?.cost).toBe(3000);
    expect(config.zones.find((z) => z.id === "dk-jylland")?.cost).toBe(6000);
    expect(config.zones.some((z) => z.country === "Norge")).toBe(true);
  });
});

describe("kranar", () => {
  it("viktintervallet följer brytpunkterna", () => {
    const cranes = [
      { minWeightKg: 20000, rangeLabel: "", crane: "B", cost: 1, establishmentNorthCost: 0 },
      { minWeightKg: 5000, rangeLabel: "", crane: "A", cost: 1, establishmentNorthCost: 0 },
    ];
    expect(craneRangeLabel(cranes, 1)).toBe("5000-19999");
    expect(craneRangeLabel(cranes, 0)).toBe("20000+");
  });
});

import { DEFAULT_CRANE_CHART, lookupCrane } from "./craneChart";

describe("krankalkylator", () => {
  it("slår upp kranstorlek och rundar uppåt", () => {
    expect(lookupCrane(DEFAULT_CRANE_CHART, 10, 15).craneTons).toBe(80);
    expect(lookupCrane(DEFAULT_CRANE_CHART, 9.2, 14.1).craneTons).toBe(lookupCrane(DEFAULT_CRANE_CHART, 10, 15).craneTons);
  });
  it("varnar utanför tabellen och är tom utan värden", () => {
    expect(lookupCrane(DEFAULT_CRANE_CHART, 61, 15).warning).toContain("60");
    expect(lookupCrane(DEFAULT_CRANE_CHART, 10, 30).warning).toContain("25");
    expect(lookupCrane(DEFAULT_CRANE_CHART, 0, 0).craneTons).toBeNull();
  });
});

describe("lyftradie", () => {
  const withCrane = { ...base, includeCrane: true };
  it("10 m ger ingen tilläggsrad", () => {
    const result = calculateFreight({ ...withCrane, liftRadiusM: 10 }, CONFIG);
    expect(result.lines.some((line) => line.label.startsWith("Tillägg lyftradie"))).toBe(false);
    expect(result.total).toBe(calculateFreight(withCrane, CONFIG).total);
  });
  it("längre radie lägger på mellanskillnaden till större kran", () => {
    const base10 = calculateFreight(withCrane, CONFIG);
    const r20 = calculateFreight({ ...withCrane, liftRadiusM: 20 }, CONFIG);
    const line = r20.lines.find((l) => l.label.startsWith("Tillägg lyftradie 20 m"));
    expect(line).toBeDefined();
    expect(r20.total - base10.total).toBeCloseTo(line!.amount);
    expect(line!.amount).toBeGreaterThan(0);
  });
  it("ingen kran, ingen radietillägg", () => {
    expect(calculateFreight({ ...base, includeCrane: false, liftRadiusM: 25 }, CONFIG).radiusInfo).toBeNull();
  });
});
