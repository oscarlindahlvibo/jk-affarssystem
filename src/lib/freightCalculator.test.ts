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

import { craneClassTons, parseSwedishNumber } from "./freightCalculator";

describe("motorn: lägsta totalpris och fullständighet", () => {
  it("automatvalet väljer lägsta totalpris, inte lägsta grundfrakt (32 ton, 4 050 mm, 300 km)", () => {
    const input = { ...base, weightKg: 32000, heightMm: 4050 };
    const auto = calculateFreight(input, CONFIG);
    const totals = auto.vehicleCandidates.filter((c) => c.possible).map((c) => c.total as number);
    expect(auto.total).toBe(Math.min(...totals));
  });
  it("raderna summerar exakt till totalen och är hela kronor", () => {
    const result = calculateFreight({ ...base, includeCrane: true, siteInspection: true, siteDelivery: true, zoneId: "dk-jylland" }, CONFIG);
    expect(result.lines.every((line) => Number.isInteger(line.amount))).toBe(true);
    expect(result.total).toBe(result.lines.reduce((sum, line) => sum + line.amount, 0));
  });
  it("redovisar kostnad, vinst och verklig marginal", () => {
    const result = calculateFreight(base, CONFIG);
    expect(result.costTotal).toBeLessThan(result.total);
    expect(result.profit).toBe(result.total - result.costTotal);
    expect(result.marginPercent).toBeCloseTo((result.profit / result.total) * 100, 5);
  });
  it("tomma eller ogiltiga värden ger tydliga fel och ofullständigt pris", () => {
    const empty = calculateFreight({ ...base, weightKg: 0, lengthMm: 0, widthMm: 0, heightMm: 0 }, CONFIG);
    expect(empty.complete).toBe(false);
    expect(empty.issues.map((i) => i.code)).toEqual(expect.arrayContaining(["missing-weight", "missing-dimensions"]));
    const bad = calculateFreight({ ...base, weightKg: Number.NaN }, CONFIG);
    expect(bad.complete).toBe(false);
    expect(bad.issues.some((i) => i.code === "invalid-weightKg")).toBe(true);
    expect(calculateFreight({ ...base, distanceKm: -5 }, CONFIG).complete).toBe(false);
  });
  it("saknat zonpris gör priset ofullständigt", () => {
    const result = calculateFreight({ ...base, zoneId: "no-2" }, CONFIG);
    expect(result.complete).toBe(false);
    expect(result.issues.some((i) => i.code === "zone-price-missing")).toBe(true);
    expect(calculateFreight({ ...base, zoneId: "finns-inte" }, CONFIG).complete).toBe(false);
  });
  it("hela vikten över största ekipage ger ingen rekommendation", () => {
    const result = calculateFreight({ ...base, weightKg: 90000 }, CONFIG);
    expect(result.selectedCategory).toBeNull();
    expect(result.complete).toBe(false);
  });
});

describe("motorn: kran utan tyst ersättning", () => {
  const withCrane = { ...base, includeCrane: true, siteInspection: false, siteDelivery: false };
  it("54 ton på 25 m kräver 500 ton men största prissatta är 250 – ofullständigt, ingen tyst ersättning", () => {
    const result = calculateFreight({ ...withCrane, weightKg: 54000, liftRadiusM: 25 }, CONFIG);
    expect(result.complete).toBe(false);
    expect(result.issues.some((i) => i.code === "crane-too-small")).toBe(true);
    expect(result.radiusInfo?.warning).toContain("500");
  });
  it("kranen som krävs är inte billigare än den för vikten även om prislistan är platt", () => {
    const flat = { ...CONFIG, cranes: CONFIG.cranes.map((c) => ({ ...c, cost: 10000 })) };
    const result = calculateFreight({ ...withCrane, weightKg: 10000, liftRadiusM: 20 }, flat);
    expect(result.effectiveCrane?.tons).toBeGreaterThan(70);
    expect(result.effectiveCrane?.upgraded).toBe(true);
    expect(result.issues.some((i) => i.code === "crane-upgrade-free")).toBe(true);
  });
  it("liten last ger minsta kran med upplysning, inte ingen kran", () => {
    const result = calculateFreight({ ...withCrane, weightKg: 1000, liftRadiusM: 12 }, CONFIG);
    expect(result.crane?.crane).toBe("70 ton");
    expect(result.issues.some((i) => i.code === "crane-below-min")).toBe(true);
  });
  it("etablering följer den kran som faktiskt krävs", () => {
    const result = calculateFreight({ ...withCrane, weightKg: 54000, liftRadiusM: 12, establishmentNorth: true }, CONFIG);
    const est = result.lines.find((l) => l.code === "establishment")!;
    const expected = Math.round((result.effectiveCrane!.establishmentNorthCost) * (1 + CONFIG.margin));
    expect(est.amount).toBe(expected);
  });
  it("krannamn utan tydlig klass tolkas inte och ger varning", () => {
    const custom = { ...CONFIG, cranes: CONFIG.cranes.map((c, i) => (i === 0 ? { ...c, crane: "Ny kran" } : c)) };
    const result = calculateFreight({ ...withCrane, weightKg: 6000, liftRadiusM: 20 }, custom);
    expect(result.issues.some((i) => i.code === "crane-class-unknown")).toBe(true);
    expect(craneClassTons({ ...CONFIG.cranes[0], crane: "LTM 1130" })).toBeNull();
    expect(craneClassTons({ ...CONFIG.cranes[0], crane: "LTM 1130", tons: 130 })).toBe(130);
    expect(craneClassTons({ ...CONFIG.cranes[0], crane: "70,5 ton" })).toBe(70.5);
  });
  it("tyngsta enskilda lyft och redskap styr kranen, inte hela godsvikten", () => {
    const whole = calculateFreight({ ...withCrane, weightKg: 24000, liftRadiusM: 15 }, CONFIG);
    const single = calculateFreight({ ...withCrane, weightKg: 24000, liftWeightKg: 8000, liftRigKg: 500, liftRadiusM: 15 }, CONFIG);
    expect(single.effectiveCrane!.tons!).toBeLessThan(whole.effectiveCrane!.tons!);
  });
  it("storstadstillägget ingår inte utan kran", () => {
    const result = calculateFreight({ ...base, cityVtlMobileCrane: true, includeCrane: false }, CONFIG);
    expect(result.lines.some((l) => l.code === "cityVtl")).toBe(false);
  });
  it("lyftradie utanför tabellen blockerar", () => {
    const result = calculateFreight({ ...withCrane, liftRadiusM: 40 }, CONFIG);
    expect(result.complete).toBe(false);
  });
});

describe("parseSwedishNumber", () => {
  it("läser svenska tal och avvisar skräp", () => {
    expect(parseSwedishNumber("12 000")).toBe(12000);
    expect(parseSwedishNumber("12 000,5")).toBe(12000.5);
    expect(parseSwedishNumber("")).toBeNull();
    expect(parseSwedishNumber("abc")).toBeNull();
    expect(parseSwedishNumber("1-2")).toBeNull();
    expect(parseSwedishNumber("-5")).toBe(-5);
  });
});
