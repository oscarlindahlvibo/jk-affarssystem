export interface FreightCategory {
  id: number;
  name: string;
  image: string;
  /** "vehicle" = ekipage som kan väljas för lasten, "service" = följebil/VTL. Saknas fältet avgör id (1–8 fordon, 10+ tjänst). */
  kind?: "vehicle" | "service";
  /** Påslag för bred last. Saknas fältet gäller det kategori 1–5. */
  wideLoadSurcharge?: boolean;
  maxWeightKg: number | null;
  maxHeightMm: number | null;
  maxLengthMm: number | null;
  maxWidthMm: number | null;
  weightBufferKg: number;
  craneWeightBufferKg: number;
  vtlWeightThresholdKg: number | null;
  permitWidthMm: number | null;
  permitWeightKg: number | null;
  routeHeightMm: number | null;
  routeWidthMm: number | null;
  pricePer10Km: number;
  fixedUnder200Km: number;
  fixedSurcharge: number;
  routeCheckPer10Km: number;
  routeCheckUnder200Km: number;
}

export interface CranePrice {
  minWeightKg: number;
  rangeLabel: string;
  crane: string;
  /** Kranklass i ton. Saknas fältet läses klassen ur namnet ("160 ton"); namn utan tydlig klass kan inte kontrolleras mot lyfttabellen. */
  tons?: number;
  cost: number;
  establishmentNorthCost: number;
}

import { DEFAULT_CRANE_CHART, lookupCrane, type CraneChart } from "./craneChart";

/** Lyftradien som grundkostnaden för mobilkran räknas på. */
export const BASE_LIFT_RADIUS_M = 10;
import { NORDIC_REGIONS } from "./nordicMapData";

const regionKeys = (prefix: string) => Object.keys(NORDIC_REGIONS).filter((key) => key.startsWith(prefix));

export type FreightCountry = "Sverige" | "Danmark" | "Finland" | "Norge";

export interface FreightZone {
  id: string;
  country: FreightCountry;
  name: string;
  /** Områden (län/regioner) på kartan som ingår i zonen, se NORDIC_REGIONS. Tom lista = syns bara i listan. */
  regions: string[];
  /** Tillägg i kronor för leverans till zonen. null = pris saknas. */
  cost: number | null;
}

export interface FreightCalculatorConfig {
  dmt: number;
  margin: number;
  wideLoadThresholdMm: number;
  wideLoadTransportIncrease: number;
  wideLoadRouteCheckIncrease: number;
  followVehicleWidthMm: number;
  followVehicleWeightKg: number;
  vtlWidthMm: number;
  extraCosts: {
    cityVtlMobileCrane: number;
    siteInspection: number;
    siteDelivery: number;
    permit: number;
  };
  zones: FreightZone[];
  craneChart?: CraneChart;
  categories: FreightCategory[];
  cranes: CranePrice[];
}

export interface FreightCalculatorChange {
  path: string;
  label: string;
  before: string | number | boolean | null;
  after: string | number | boolean | null;
}

export interface FreightCalculatorChangeLogEntry {
  id: string;
  changedAt: string;
  changedBy: string;
  source: "app" | "excel";
  summary: string;
  changes: FreightCalculatorChange[];
}

export interface FreightCalculationInput {
  distanceKm: number;
  weightKg: number;
  lengthMm: number;
  widthMm: number;
  heightMm: number;
  selectedCategoryId?: number | null;
  includeCrane: boolean;
  cityVtlMobileCrane: boolean;
  siteInspection: boolean;
  siteDelivery: boolean;
  establishmentNorth: boolean;
  zoneId?: string | null;
  /** Lyftradie i meter (avstånd kran–last). Grundkostnaden gäller 10 m; längre radie kan kräva större kran. */
  liftRadiusM?: number;
  /** Tyngsta enskilda lyft i kg. Saknas värdet används hela godsvikten. */
  liftWeightKg?: number;
  /** Lyftredskap (stroppar, ok, krokblock) i kg. Saknas värdet används fordonskategorins kranviktbuffert. */
  liftRigKg?: number;
  /** Antal lyft (påverkar tiden, inte kranklassen). Bara upplysning i beräkningen. */
  liftCount?: number;
}

export type FreightLineCode =
  | "transport" | "followVehicle" | "vtl" | "cityVtl" | "routeCheck" | "siteInspection" | "siteDelivery"
  | "permit" | "crane" | "craneUpgrade" | "zone" | "establishment";

export interface FreightCostLine {
  label: string;
  /** Pris i hela kronor (inklusive påslag). */
  amount: number;
  /** Stabil kod för koppling till offert m.m. */
  code?: FreightLineCode;
  /** JK:s kostnad före påslag, i hela kronor. */
  cost?: number;
}

export type IssueSeverity = "error" | "warning" | "info";

export interface CalcIssue {
  code: string;
  severity: IssueSeverity;
  message: string;
  /** error = priset är ofullständigt och bör inte användas som offert utan manuell bedömning. */
  field?: string;
}

export interface EffectiveCrane {
  label: string;
  tons: number | null;
  cost: number;
  establishmentNorthCost: number;
  /** Kranen är större än vad vikten ensam kräver. */
  upgraded: boolean;
}

export interface FreightCalculationResult {
  selectedCategory: FreightCategory | null;
  vehicleCandidates: Array<{ category: FreightCategory; possible: boolean; transportCost: number; reason?: string; total: number | null }>;
  warning: string | null;
  categoryOverrideWarning: string | null;
  requirements: {
    followVehicle: boolean;
    vtl: boolean;
    cityVtlMobileCrane: boolean;
    permit: boolean;
    routeCheck: boolean;
  };
  crane: CranePrice | null;
  lines: FreightCostLine[];
  zone: FreightZone | null;
  zoneWarning: string | null;
  radiusInfo: { neededCraneTons: number; extraCraneLabel: string | null; warning: string | null } | null;
  /** Den kran som faktiskt krävs (kan vara större än `crane`, som är kranen för vikten). */
  effectiveCrane: EffectiveCrane | null;
  issues: CalcIssue[];
  /** Falskt när något måste bedömas manuellt (pris eller kapacitet saknas). */
  complete: boolean;
  total: number;
  costTotal: number;
  profit: number;
  /** Verklig marginal (pris − kostnad) / pris, i procent. Påslaget i inställningarna är något annat. */
  marginPercent: number | null;
}

export const DEFAULT_FREIGHT_CALCULATOR_CONFIG: FreightCalculatorConfig = {
  dmt: 0,
  margin: 0.15,
  wideLoadThresholdMm: 3600,
  wideLoadTransportIncrease: 0.1,
  wideLoadRouteCheckIncrease: 0.1,
  followVehicleWidthMm: 3100,
  followVehicleWeightKg: 30000,
  vtlWidthMm: 4100,
  extraCosts: {
    cityVtlMobileCrane: 10000,
    siteInspection: 7000,
    siteDelivery: 7000,
    permit: 1800,
  },
  zones: [
    { id: "se", country: "Sverige", name: "Sverige", regions: regionKeys("se-"), cost: 0 },
    { id: "dk-sjalland", country: "Danmark", name: "Själland", regions: ["dk-hovedstaden", "dk-sjaelland"], cost: 2500 },
    { id: "dk-jylland", country: "Danmark", name: "Jylland/Fyn", regions: ["dk-syddanmark", "dk-midtjylland", "dk-nordjylland"], cost: 5500 },
    { id: "fi", country: "Finland", name: "Finland", regions: regionKeys("fi-"), cost: null },
    { id: "no-1", country: "Norge", name: "Zon 1 – Sydöstra Norge", regions: ["no-oslo", "no-akershus", "no-ostfold", "no-buskerud", "no-vestfold", "no-telemark", "no-hedmark", "no-oppland"], cost: null },
    { id: "no-2", country: "Norge", name: "Zon 2 – Sydvästra Norge", regions: ["no-sogn-og-fjordane", "no-hordaland", "no-rogaland", "no-vest-agder", "no-aust-agder"], cost: null },
    { id: "no-3", country: "Norge", name: "Zon 3 – Mellannorge", regions: ["no-nord-trondelag", "no-sor-trondelag", "no-more-og-romsdal"], cost: null },
    { id: "no-4", country: "Norge", name: "Zon 4 – Norra Norge", regions: ["no-finnmark", "no-troms", "no-nordland"], cost: null },
  ],
  categories: [
    { id: 1, name: "2 axl låglastare", image: "/calculator/image2.png", maxWeightKg: 20000, maxHeightMm: 4120, maxLengthMm: 11000, maxWidthMm: 4500, weightBufferKg: 2000, craneWeightBufferKg: 2000, vtlWeightThresholdKg: null, permitWidthMm: 3500, permitWeightKg: 30000, routeHeightMm: 4120, routeWidthMm: 4100, pricePer10Km: 480, fixedUnder200Km: 14000, fixedSurcharge: 0, routeCheckPer10Km: 190, routeCheckUnder200Km: 13500 },
    { id: 2, name: "3 axl låglastare", image: "/calculator/image3.png", maxWeightKg: 36000, maxHeightMm: 4120, maxLengthMm: 11000, maxWidthMm: 4500, weightBufferKg: 2000, craneWeightBufferKg: 2000, vtlWeightThresholdKg: 33000, permitWidthMm: 3500, permitWeightKg: 30000, routeHeightMm: 4120, routeWidthMm: 4100, pricePer10Km: 520, fixedUnder200Km: 16000, fixedSurcharge: 0, routeCheckPer10Km: 190, routeCheckUnder200Km: 13500 },
    { id: 3, name: "3 axl låglastare med balk", image: "/calculator/image4.png", maxWeightKg: 40000, maxHeightMm: 4120, maxLengthMm: 14700, maxWidthMm: 4500, weightBufferKg: 2000, craneWeightBufferKg: 2000, vtlWeightThresholdKg: 35000, permitWidthMm: 3500, permitWeightKg: 30000, routeHeightMm: 4120, routeWidthMm: 4100, pricePer10Km: 520, fixedUnder200Km: 16000, fixedSurcharge: 5000, routeCheckPer10Km: 190, routeCheckUnder200Km: 13500 },
    { id: 4, name: "4 axl låglastare", image: "/calculator/image5.png", maxWeightKg: 54000, maxHeightMm: 4120, maxLengthMm: 12500, maxWidthMm: 4500, weightBufferKg: 2000, craneWeightBufferKg: 2000, vtlWeightThresholdKg: 35000, permitWidthMm: 3500, permitWeightKg: 30000, routeHeightMm: 4120, routeWidthMm: 4100, pricePer10Km: 760, fixedUnder200Km: 20000, fixedSurcharge: 0, routeCheckPer10Km: 190, routeCheckUnder200Km: 13500 },
    { id: 5, name: "2 + 4 SL/ET låglastare", image: "/calculator/image6.png", maxWeightKg: 60000, maxHeightMm: 4400, maxLengthMm: 16000, maxWidthMm: 4500, weightBufferKg: 2000, craneWeightBufferKg: 2000, vtlWeightThresholdKg: 25000, permitWidthMm: 3500, permitWeightKg: 30000, routeHeightMm: 4000, routeWidthMm: 4100, pricePer10Km: 800, fixedUnder200Km: 20000, fixedSurcharge: 8000, routeCheckPer10Km: 190, routeCheckUnder200Km: 13500 },
    { id: 6, name: "6 axl jumbo", image: "/calculator/image7.png", maxWeightKg: 60000, maxHeightMm: 3500, maxLengthMm: 15500, maxWidthMm: 4500, weightBufferKg: 2000, craneWeightBufferKg: 2000, vtlWeightThresholdKg: 45000, permitWidthMm: 3500, permitWeightKg: 30000, routeHeightMm: null, routeWidthMm: 4300, pricePer10Km: 760, fixedUnder200Km: 20000, fixedSurcharge: 0, routeCheckPer10Km: 190, routeCheckUnder200Km: 13500 },
    { id: 7, name: "4 axl jumbo", image: "/calculator/image8.png", maxWeightKg: 36000, maxHeightMm: 3600, maxLengthMm: 15000, maxWidthMm: 4500, weightBufferKg: 2000, craneWeightBufferKg: 2000, vtlWeightThresholdKg: 40000, permitWidthMm: 3500, permitWeightKg: 30000, routeHeightMm: null, routeWidthMm: 4300, pricePer10Km: 440, fixedUnder200Km: 13000, fixedSurcharge: 0, routeCheckPer10Km: 190, routeCheckUnder200Km: 13500 },
    { id: 8, name: "3 axl jumbo", image: "/calculator/image9.png", maxWeightKg: 28000, maxHeightMm: 3600, maxLengthMm: 15000, maxWidthMm: 4500, weightBufferKg: 2000, craneWeightBufferKg: 2000, vtlWeightThresholdKg: null, permitWidthMm: 3500, permitWeightKg: 30000, routeHeightMm: null, routeWidthMm: 4300, pricePer10Km: 400, fixedUnder200Km: 12000, fixedSurcharge: 0, routeCheckPer10Km: 190, routeCheckUnder200Km: 13500 },
    { id: 10, name: "Följebil", image: "/calculator/image11.png", maxWeightKg: null, maxHeightMm: null, maxLengthMm: null, maxWidthMm: null, weightBufferKg: 0, craneWeightBufferKg: 0, vtlWeightThresholdKg: null, permitWidthMm: null, permitWeightKg: null, routeHeightMm: null, routeWidthMm: null, pricePer10Km: 240, fixedUnder200Km: 8000, fixedSurcharge: 0, routeCheckPer10Km: 0, routeCheckUnder200Km: 0 },
    { id: 11, name: "VTL", image: "/calculator/image12.png", maxWeightKg: null, maxHeightMm: null, maxLengthMm: null, maxWidthMm: null, weightBufferKg: 0, craneWeightBufferKg: 0, vtlWeightThresholdKg: null, permitWidthMm: null, permitWeightKg: null, routeHeightMm: null, routeWidthMm: null, pricePer10Km: 280, fixedUnder200Km: 12500, fixedSurcharge: 0, routeCheckPer10Km: 0, routeCheckUnder200Km: 0 },
  ],
  cranes: [
    { minWeightKg: 5000, rangeLabel: "5000-16999", crane: "70 ton", cost: 12800, establishmentNorthCost: 4000 },
    { minWeightKg: 17000, rangeLabel: "17000-19999", crane: "90 ton", cost: 29500, establishmentNorthCost: 4000 },
    { minWeightKg: 20000, rangeLabel: "20000-24999", crane: "100 ton", cost: 34592, establishmentNorthCost: 4000 },
    { minWeightKg: 25000, rangeLabel: "25000-29999", crane: "110 ton", cost: 40000, establishmentNorthCost: 4000 },
    { minWeightKg: 30000, rangeLabel: "30000-34999", crane: "130 ton", cost: 42376, establishmentNorthCost: 4000 },
    { minWeightKg: 35000, rangeLabel: "35000-39999", crane: "150 ton", cost: 51092, establishmentNorthCost: 4000 },
    { minWeightKg: 40000, rangeLabel: "40000-44999", crane: "160 ton", cost: 56100, establishmentNorthCost: 5000 },
    { minWeightKg: 45000, rangeLabel: "45000-49999", crane: "160 ton", cost: 56100, establishmentNorthCost: 5000 },
    { minWeightKg: 50000, rangeLabel: "50000-54999", crane: "200 ton", cost: 62300, establishmentNorthCost: 5000 },
    { minWeightKg: 55000, rangeLabel: "55000-59999", crane: "220 ton", cost: 68000, establishmentNorthCost: 5000 },
    { minWeightKg: 60000, rangeLabel: "60000-70000", crane: "250 ton", cost: 70000, establishmentNorthCost: 8000 },
  ],
};

export const DEFAULT_FREIGHT_CALCULATOR_CHANGE_LOG: FreightCalculatorChangeLogEntry[] = [
  {
    id: "excel-v9-20260921",
    changedAt: "2026-09-21T00:00:00.000Z",
    changedBy: "Excel-ändringslogg",
    source: "excel",
    summary: "v9: Justerat pris för 70 och 90 T mobilkran samt ändrat brytpunkt mellan dessa från 15 till 17 ton.",
    changes: [],
  },
  {
    id: "excel-v8-dk-20260826",
    changedAt: "2026-08-26T00:00:00.000Z",
    changedBy: "Excel-ändringslogg",
    source: "excel",
    summary: "v8: Lagt till Danmarkstillägg för Själland samt Jylland/Fyn.",
    changes: [],
  },
  {
    id: "excel-v8-validation-20260826",
    changedAt: "2026-08-26T00:00:00.000Z",
    changedBy: "Excel-ändringslogg",
    source: "excel",
    summary: "v8: Justerat validering för bindestreck i inmatningsfält.",
    changes: [],
  },
  {
    id: "excel-v7-20260806",
    changedAt: "2026-08-06T00:00:00.000Z",
    changedBy: "Excel-ändringslogg",
    source: "excel",
    summary:
      "v7: Lagt på 10 % på grundfrakt och vägrekning för kategori 1-5 när bredd överskrider 3,6 meter. Lagt till ändringsbara uppräkningsvärden.",
    changes: [],
  },
  {
    id: "excel-log-created-20260806",
    changedAt: "2026-08-06T00:00:00.000Z",
    changedBy: "Excel-ändringslogg",
    source: "excel",
    summary: "Ändringslogg införd i Excel-dokumentet.",
    changes: [],
  },
];

const GLOBAL_CHANGE_LABELS: Array<[keyof FreightCalculatorConfig, string]> = [
  ["dmt", "DMT"],
  ["margin", "Påslag marginal"],
  ["wideLoadThresholdMm", "Bred last från"],
  ["wideLoadTransportIncrease", "Höjning grundtransport"],
  ["wideLoadRouteCheckIncrease", "Höjning vägrekning"],
  ["followVehicleWidthMm", "Följebil bredd från"],
  ["followVehicleWeightKg", "Följebil vikt från"],
  ["vtlWidthMm", "VTL bredd från"],
];

const PERCENT_CHANGE_KEYS = new Set<keyof FreightCalculatorConfig>([
  "dmt",
  "margin",
  "wideLoadTransportIncrease",
  "wideLoadRouteCheckIncrease",
]);

const EXTRA_COST_LABELS: Array<[keyof FreightCalculatorConfig["extraCosts"], string]> = [
  ["cityVtlMobileCrane", "VTL mobilkran storstad"],
  ["siteInspection", "Besiktning av site"],
  ["siteDelivery", "Leverans på site"],
  ["permit", "Dispenskostnader"],
];

const CATEGORY_CHANGE_LABELS: Array<[keyof FreightCategory, string]> = [
  ["name", "Namn"],
  ["maxWeightKg", "Max vikt"],
  ["maxLengthMm", "Max längd"],
  ["maxWidthMm", "Max bredd"],
  ["maxHeightMm", "Max höjd"],
  ["weightBufferKg", "Viktbuffert"],
  ["craneWeightBufferKg", "Kranviktbuffert"],
  ["vtlWeightThresholdKg", "VTL viktgräns"],
  ["permitWidthMm", "Dispens bredd"],
  ["permitWeightKg", "Dispens vikt"],
  ["routeHeightMm", "Vägrekning höjd"],
  ["routeWidthMm", "Vägrekning bredd"],
  ["pricePer10Km", "SEK/mil"],
  ["fixedUnder200Km", "Fast under 20 mil"],
  ["fixedSurcharge", "Fast tillägg"],
  ["routeCheckPer10Km", "Vägrekning/mil"],
  ["routeCheckUnder200Km", "Vägrekning under 20 mil"],
];

const CRANE_CHANGE_LABELS: Array<[keyof CranePrice, string]> = [
  ["minWeightKg", "Brytpunkt vikt"],
  ["rangeLabel", "Viktintervall"],
  ["crane", "Kran"],
  ["tons", "Kranklass (ton)"],
  ["cost", "Lossningskostnad"],
  ["establishmentNorthCost", "Etablering norr"],
];

function validChart(chart: unknown): chart is CraneChart {
  const candidate = chart as CraneChart | undefined;
  return Boolean(
    candidate && Array.isArray(candidate.rows) && candidate.rows.length > 0 && typeof candidate.minRadiusM === "number" && typeof candidate.maxRadiusM === "number" &&
      candidate.rows.every((row) => Array.isArray(row) && row.length === candidate.maxRadiusM - candidate.minRadiusM + 1)
  );
}

/** Läser en sparad konfiguration (kan vara från före zoner/egna kategorier) och fyller i det som saknas. */
export function normalizeFreightConfig(raw: unknown): FreightCalculatorConfig {
  const base = DEFAULT_FREIGHT_CALCULATOR_CONFIG;
  if (!raw || typeof raw !== "object") return base;
  const stored = raw as Partial<Omit<FreightCalculatorConfig, "extraCosts">> & { extraCosts?: Partial<Record<string, number>> };
  const extra: Partial<Record<string, number>> = stored.extraCosts ?? {};
  let zones = stored.zones;
  if (Array.isArray(zones)) {
    // Zoner sparade före länsindelningen hade bara en kartyta (region): ta över standardens län för den.
    zones = zones.map((zone) => {
      // Finland var tidigare ett enda område ("fi"); nu finns landskapen.
      if (Array.isArray(zone.regions)) return zone.regions.includes("fi") ? { ...zone, regions: [...zone.regions.filter((key) => key !== "fi"), ...regionKeys("fi-")] } : zone;
      const legacy = (zone as { region?: string }).region;
      const fallback = base.zones.find((candidate) => candidate.id === zone.id || (legacy && candidate.id === legacy));
      return { ...zone, regions: fallback?.regions ?? [] };
    });
  } else {
    zones = base.zones.map((zone) => {
      if (zone.id === "dk-sjalland" && typeof extra.denmarkZealand === "number") return { ...zone, cost: extra.denmarkZealand };
      if (zone.id === "dk-jylland" && typeof extra.denmarkJutlandFunen === "number") return { ...zone, cost: extra.denmarkJutlandFunen };
      return zone;
    });
  }
  if (!zones.some((zone) => zone.regions.some((key) => key.startsWith("se-")))) {
    zones = [base.zones[0], ...zones.filter((zone) => zone.id !== "se")];
  }
  return {
    ...base,
    ...stored,
    extraCosts: {
      cityVtlMobileCrane: extra.cityVtlMobileCrane ?? base.extraCosts.cityVtlMobileCrane,
      siteInspection: extra.siteInspection ?? base.extraCosts.siteInspection,
      siteDelivery: extra.siteDelivery ?? base.extraCosts.siteDelivery,
      permit: extra.permit ?? base.extraCosts.permit,
    },
    zones,
    craneChart: validChart(stored.craneChart) ? stored.craneChart : DEFAULT_CRANE_CHART,
    categories: Array.isArray(stored.categories) && stored.categories.length > 0 ? stored.categories : base.categories,
    cranes: Array.isArray(stored.cranes) && stored.cranes.length > 0 ? stored.cranes : base.cranes,
  };
}

/** Kranarnas viktintervall skrivs ut från brytpunkterna så att det alltid stämmer när man lägger till eller ändrar en kran. */
export function craneRangeLabel(cranes: CranePrice[], index: number): string {
  const sorted = [...cranes].map((crane, i) => ({ crane, i })).sort((a, b) => a.crane.minWeightKg - b.crane.minWeightKg);
  const position = sorted.findIndex((entry) => entry.i === index);
  const current = cranes[index];
  const next = sorted[position + 1]?.crane;
  return next ? `${current.minWeightKg}-${next.minWeightKg - 1}` : `${current.minWeightKg}+`;
}

function addChange(
  changes: FreightCalculatorChange[],
  path: string,
  label: string,
  before: string | number | boolean | null,
  after: string | number | boolean | null
) {
  if (before === after) return;
  changes.push({ path, label, before, after });
}

export function collectFreightCalculatorChanges(
  before: FreightCalculatorConfig,
  after: FreightCalculatorConfig
): FreightCalculatorChange[] {
  const changes: FreightCalculatorChange[] = [];

  for (const [key, label] of GLOBAL_CHANGE_LABELS) {
    const beforeValue = before[key];
    const afterValue = after[key];
    if (typeof beforeValue === "number" && typeof afterValue === "number") {
      const isPercent = PERCENT_CHANGE_KEYS.has(key);
      addChange(
        changes,
        key,
        isPercent ? `${label} (%)` : label,
        isPercent ? beforeValue * 100 : beforeValue,
        isPercent ? afterValue * 100 : afterValue
      );
    }
  }

  for (const [key, label] of EXTRA_COST_LABELS) {
    addChange(changes, `extraCosts.${key}`, label, before.extraCosts[key], after.extraCosts[key]);
  }

  const beforeCategories = new Map(before.categories.map((category) => [category.id, category]));
  for (const category of after.categories) {
    const previous = beforeCategories.get(category.id);
    if (!previous) {
      addChange(changes, `categories.${category.id}`, `Kategori ${category.id}`, null, category.name);
      continue;
    }
    for (const [key, label] of CATEGORY_CHANGE_LABELS) {
      const beforeValue = previous[key];
      const afterValue = category[key];
      if (typeof beforeValue !== "object" && typeof afterValue !== "object") {
        addChange(changes, `categories.${category.id}.${key}`, `${category.name}: ${label}`, beforeValue ?? null, afterValue ?? null);
      }
    }
  }
  for (const category of before.categories) {
    if (!after.categories.some((next) => next.id === category.id)) {
      addChange(changes, `categories.${category.id}`, `Kategori ${category.id}`, category.name, null);
    }
  }

  const beforeZones = new Map(before.zones.map((zone) => [zone.id, zone]));
  for (const zone of after.zones) {
    const previous = beforeZones.get(zone.id);
    const title = `${zone.country}, ${zone.name}`;
    if (!previous) {
      addChange(changes, `zones.${zone.id}`, `Zon ${title}`, null, zone.cost);
      continue;
    }
    addChange(changes, `zones.${zone.id}.name`, `Zon ${previous.country}: namn`, previous.name, zone.name);
    addChange(changes, `zones.${zone.id}.regions`, `Zon ${title}: antal områden`, previous.regions.length, zone.regions.length);
    addChange(changes, `zones.${zone.id}.cost`, `Zon ${title}: tillägg`, previous.cost, zone.cost);
  }
  for (const zone of before.zones) {
    if (!after.zones.some((next) => next.id === zone.id)) addChange(changes, `zones.${zone.id}`, `Zon ${zone.country}, ${zone.name}`, zone.cost, null);
  }

  if (before.craneChart && after.craneChart) {
    let cells = 0;
    after.craneChart.rows.forEach((row, i) => row.forEach((value, j) => { if (before.craneChart?.rows[i]?.[j] !== value) cells += 1; }));
    addChange(changes, "craneChart", "Krankalkylator: ändrade celler i lyfttabellen", 0, cells);
  }

  const maxCraneRows = Math.max(before.cranes.length, after.cranes.length);
  for (let index = 0; index < maxCraneRows; index += 1) {
    const previous = before.cranes[index];
    const next = after.cranes[index];
    const rowLabel = next?.rangeLabel ?? previous?.rangeLabel ?? `Rad ${index + 1}`;
    if (!previous && next) {
      addChange(changes, `cranes.${index}`, `Mobilkran ${rowLabel}`, null, next.crane);
      continue;
    }
    if (previous && !next) {
      addChange(changes, `cranes.${index}`, `Mobilkran ${rowLabel}`, previous.crane, null);
      continue;
    }
    if (!previous || !next) continue;
    for (const [key, label] of CRANE_CHANGE_LABELS) {
      addChange(changes, `cranes.${index}.${key}`, `Mobilkran ${rowLabel}: ${label}`, previous[key] ?? null, next[key] ?? null);
    }
  }

  return changes;
}

export function isServiceCategory(category: FreightCategory): boolean {
  return category.kind ? category.kind === "service" : category.id >= 10;
}

function hasWideSurcharge(category: FreightCategory): boolean {
  return category.wideLoadSurcharge ?? (!isServiceCategory(category) && category.id <= 5);
}

/** Läser ett tal som skrivits på svenska ("12 000", "12,5"). Tomt eller ogiltigt ger null. */
export function parseSwedishNumber(text: string): number | null {
  const cleaned = text.replace(/[\s  ]/g, "").replace(",", ".");
  if (cleaned === "") return null;
  if (!/^-?\d*\.?\d+$/.test(cleaned)) return null;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}

/** Kranklass i ton: explicit fält, annars "<tal> ton" i namnet. Annat namn ger null (klassen kan inte avgöras). */
export function craneClassTons(row: CranePrice): number | null {
  if (typeof row.tons === "number" && Number.isFinite(row.tons) && row.tons > 0) return row.tons;
  const match = /(\d+(?:[.,]\d+)?)\s*(?:ton|t)\b/i.exec(row.crane);
  return match ? Number(match[1].replace(",", ".")) : null;
}

interface Priced {
  price: number;
  cost: number;
}

function withMargin(value: number, config: FreightCalculatorConfig): Priced {
  return { price: value * (1 + config.margin), cost: value };
}

function withDmtAndMargin(value: number, config: FreightCalculatorConfig): Priced {
  const cost = value + value * config.dmt;
  return { price: cost * (1 + config.margin), cost };
}

function scale(priced: Priced, factor: number): Priced {
  return { price: priced.price * factor, cost: priced.cost * factor };
}

function pricedTransport(category: FreightCategory, distanceKm: number, config: FreightCalculatorConfig, widthMm: number): Priced {
  const distance10Km = distanceKm / 10;
  const isService = isServiceCategory(category);
  const per10Km = isService ? withMargin(category.pricePer10Km, config) : withDmtAndMargin(category.pricePer10Km, config);
  const fixedUnder200 = withMargin(category.fixedUnder200Km, config);
  const fixedSurcharge = isService ? withMargin(category.fixedSurcharge, config) : withDmtAndMargin(category.fixedSurcharge, config);
  const base: Priced =
    distance10Km < 20
      ? { price: fixedUnder200.price + fixedSurcharge.price, cost: fixedUnder200.cost + fixedSurcharge.cost }
      : { price: distance10Km * per10Km.price + fixedSurcharge.price, cost: distance10Km * per10Km.cost + fixedSurcharge.cost };
  return hasWideSurcharge(category) && widthMm > config.wideLoadThresholdMm ? scale(base, 1 + config.wideLoadTransportIncrease) : base;
}

function routeCheckNeeded(category: FreightCategory, input: FreightCalculationInput) {
  const needsHeight = category.routeHeightMm !== null && input.heightMm > category.routeHeightMm;
  const needsWidth = category.routeWidthMm !== null && input.widthMm > category.routeWidthMm;
  return needsHeight || needsWidth;
}

function routeCheckPriced(category: FreightCategory, input: FreightCalculationInput, config: FreightCalculatorConfig): Priced {
  const distance10Km = input.distanceKm / 10;
  const per10Km = withDmtAndMargin(category.routeCheckPer10Km, config);
  const fixedUnder200 = withMargin(category.routeCheckUnder200Km, config);
  const base: Priced = distance10Km < 20 ? fixedUnder200 : scale(per10Km, distance10Km);
  return hasWideSurcharge(category) && input.widthMm > config.wideLoadThresholdMm ? scale(base, 1 + config.wideLoadRouteCheckIncrease) : base;
}

function possibleReasons(category: FreightCategory, input: FreightCalculationInput): string[] {
  const reasons: string[] = [];
  if (category.maxWeightKg !== null && input.weightKg + category.weightBufferKg > category.maxWeightKg) reasons.push("Vikt");
  if (category.maxLengthMm !== null && input.lengthMm > category.maxLengthMm) reasons.push("Längd");
  if (category.maxWidthMm !== null && input.widthMm > category.maxWidthMm) reasons.push("Bredd");
  if (category.maxHeightMm !== null && input.heightMm > category.maxHeightMm) reasons.push("Höjd");
  return reasons;
}

function validateInput(input: FreightCalculationInput): CalcIssue[] {
  const issues: CalcIssue[] = [];
  const numeric: Array<[keyof FreightCalculationInput, string]> = [
    ["distanceKm", "Avstånd"], ["weightKg", "Vikt"], ["lengthMm", "Längd"], ["widthMm", "Bredd"], ["heightMm", "Höjd"],
  ];
  for (const [key, label] of numeric) {
    const value = input[key];
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
      issues.push({ code: `invalid-${key}`, severity: "error", field: key, message: `${label} är ogiltigt. Ange ett tal som är noll eller större.` });
    }
  }
  if (issues.length > 0) return issues;
  if (input.weightKg <= 0) issues.push({ code: "missing-weight", severity: "error", field: "weightKg", message: "Vikt saknas. Fyll i lastens vikt." });
  if (input.lengthMm <= 0 || input.widthMm <= 0 || input.heightMm <= 0) {
    issues.push({ code: "missing-dimensions", severity: "error", field: "dimensions", message: "Mått saknas. Fyll i längd, bredd och höjd." });
  }
  if (input.distanceKm <= 0) issues.push({ code: "missing-distance", severity: "warning", field: "distanceKm", message: "Avstånd är 0 km. Priset gäller då som för en kort transport." });
  return issues;
}

interface CranePlan {
  base: CranePrice | null;
  effective: EffectiveCrane | null;
  upgradeLabel: string | null;
  neededTons: number | null;
  issues: CalcIssue[];
}

function planCrane(craneWeightKg: number, radiusM: number, config: FreightCalculatorConfig): CranePlan {
  const issues: CalcIssue[] = [];
  const priced = [...config.cranes].sort((a, b) => a.minWeightKg - b.minWeightKg);
  if (priced.length === 0) {
    issues.push({ code: "no-cranes", severity: "error", field: "crane", message: "Det finns inga prissatta mobilkranar i inställningarna." });
    return { base: null, effective: null, upgradeLabel: null, neededTons: null, issues };
  }
  const byWeight = [...priced].reverse().find((row) => craneWeightKg >= row.minWeightKg) ?? null;
  const base = byWeight ?? priced[0];
  if (!byWeight) {
    issues.push({ code: "crane-below-min", severity: "info", field: "crane", message: `Lyftvikten är under prislistans lägsta intervall (${priced[0].minWeightKg} kg). Minsta kran (${priced[0].crane}) används.` });
  }
  const baseTons = craneClassTons(base);
  const asEffective = (row: CranePrice, upgraded: boolean): EffectiveCrane => ({ label: row.crane, tons: craneClassTons(row), cost: row.cost, establishmentNorthCost: row.establishmentNorthCost, upgraded });

  const chart = config.craneChart ?? DEFAULT_CRANE_CHART;
  const lookup = lookupCrane(chart, craneWeightKg / 1000, radiusM);
  if (lookup.craneTons === null) {
    issues.push({ code: "crane-chart-missing", severity: "error", field: "crane", message: lookup.warning ?? "Lyfttabellen saknar värde för vikten och radien. Bedöm kran och pris manuellt." });
    return { base, effective: asEffective(base, false), upgradeLabel: null, neededTons: null, issues };
  }
  const needed = lookup.craneTons;
  if (baseTons === null) {
    issues.push({ code: "crane-class-unknown", severity: "warning", field: "crane", message: `Kranklassen för "${base.crane}" kan inte läsas. Skriv t.ex. "100 ton" i namnet så kan lyfttabellen kontrolleras.` });
    return { base, effective: asEffective(base, false), upgradeLabel: null, neededTons: needed, issues };
  }
  if (baseTons >= needed) return { base, effective: asEffective(base, false), upgradeLabel: null, neededTons: needed, issues };

  const larger = priced
    .map((row) => ({ row, tons: craneClassTons(row) }))
    .filter((entry): entry is { row: CranePrice; tons: number } => entry.tons !== null && entry.tons >= needed)
    .sort((a, b) => a.tons - b.tons || a.row.cost - b.row.cost)[0];
  if (!larger) {
    const biggest = priced
      .map((row) => ({ row, tons: craneClassTons(row) }))
      .filter((entry): entry is { row: CranePrice; tons: number } => entry.tons !== null)
      .sort((a, b) => b.tons - a.tons)[0];
    issues.push({
      code: "crane-too-small",
      severity: "error",
      field: "crane",
      message: `Lyftet kräver ungefär ${needed} tons kran men största prissatta kran är ${biggest ? biggest.row.crane : "okänd"}. Kranpriset är ofullständigt – bedöm manuellt.`,
    });
    return { base, effective: asEffective(biggest?.row ?? base, true), upgradeLabel: null, neededTons: needed, issues };
  }
  if (larger.row.cost <= base.cost) {
    issues.push({ code: "crane-upgrade-free", severity: "warning", field: "crane", message: `Lyftet kräver ${larger.row.crane} men den kostar inte mer än ${base.crane} i prislistan. Kontrollera prislistan.` });
  }
  return { base, effective: asEffective(larger.row, true), upgradeLabel: larger.row.crane, neededTons: needed, issues };
}

interface Scenario {
  lines: FreightCostLine[];
  issues: CalcIssue[];
  requirements: FreightCalculationResult["requirements"];
  crane: CranePrice | null;
  effectiveCrane: EffectiveCrane | null;
  radiusInfo: FreightCalculationResult["radiusInfo"];
  zone: FreightZone | null;
  total: number;
  costTotal: number;
}

function buildScenario(input: FreightCalculationInput, config: FreightCalculatorConfig, category: FreightCategory): Scenario {
  const serviceFollow = config.categories.find((candidate) => candidate.id === 10);
  const serviceVtl = config.categories.find((candidate) => candidate.id === 11);
  const issues: CalcIssue[] = [];
  const lines: FreightCostLine[] = [];
  const add = (code: FreightLineCode, label: string, priced: Priced) => {
    lines.push({ code, label, amount: Math.round(priced.price), cost: Math.round(priced.cost) });
  };

  const followVehicle = input.widthMm > config.followVehicleWidthMm || input.weightKg + 2000 > config.followVehicleWeightKg;
  const vtl = input.widthMm > config.vtlWidthMm || Boolean(category.vtlWeightThresholdKg && input.weightKg + category.weightBufferKg > category.vtlWeightThresholdKg);
  const permit =
    (category.permitWidthMm !== null && input.widthMm > category.permitWidthMm) ||
    (category.permitWeightKg !== null && input.weightKg > category.permitWeightKg);
  const routeCheck = routeCheckNeeded(category, input);

  add("transport", "Grundkostnad transport", pricedTransport(category, input.distanceKm, config, input.widthMm));
  if (followVehicle) {
    if (serviceFollow) add("followVehicle", "Följebil", pricedTransport(serviceFollow, input.distanceKm, config, input.widthMm));
    else issues.push({ code: "no-follow-tariff", severity: "error", field: "followVehicle", message: "Följebil krävs men tariff saknas i inställningarna." });
  }
  if (vtl) {
    if (serviceVtl) add("vtl", "VTL", pricedTransport(serviceVtl, input.distanceKm, config, input.widthMm));
    else issues.push({ code: "no-vtl-tariff", severity: "error", field: "vtl", message: "VTL krävs men tariff saknas i inställningarna." });
  }
  if (input.cityVtlMobileCrane) {
    if (input.includeCrane) add("cityVtl", "VTL tillägg mobilkran storstad", withMargin(config.extraCosts.cityVtlMobileCrane, config));
    else issues.push({ code: "city-vtl-without-crane", severity: "info", field: "cityVtlMobileCrane", message: "Storstadstillägget gäller mobilkran och ingår inte eftersom kran är avstängd." });
  }
  if (routeCheck) add("routeCheck", "Vägrekning", routeCheckPriced(category, input, config));
  if (input.siteInspection) add("siteInspection", "Besiktning av site", withMargin(config.extraCosts.siteInspection, config));
  if (input.siteDelivery) add("siteDelivery", "Leverans på site", withMargin(config.extraCosts.siteDelivery, config));
  if (permit) add("permit", "Dispens", withMargin(config.extraCosts.permit, config));

  let crane: CranePrice | null = null;
  let effectiveCrane: EffectiveCrane | null = null;
  let radiusInfo: FreightCalculationResult["radiusInfo"] = null;
  if (input.includeCrane) {
    const liftRadius = input.liftRadiusM ?? BASE_LIFT_RADIUS_M;
    const liftWeight = (input.liftWeightKg && input.liftWeightKg > 0 ? input.liftWeightKg : input.weightKg) + (input.liftRigKg ?? category.craneWeightBufferKg);
    const plan = planCrane(liftWeight, liftRadius, config);
    issues.push(...plan.issues);
    crane = plan.base;
    effectiveCrane = plan.effective;
    if (plan.base) {
      add("crane", `Grundkostnad mobilkran (${plan.base.crane})`, withMargin(plan.base.cost, config));
    }
    let extraLabel: string | null = null;
    if (plan.base && plan.effective && plan.upgradeLabel && plan.effective.cost > plan.base.cost) {
      const label =
        liftRadius > BASE_LIFT_RADIUS_M
          ? `Tillägg lyftradie ${liftRadius} m (${plan.effective.label} i stället för ${plan.base.crane})`
          : `Tillägg kranklass (${plan.effective.label} i stället för ${plan.base.crane})`;
      add("craneUpgrade", label, withMargin(plan.effective.cost - plan.base.cost, config));
      extraLabel = plan.effective.label;
    }
    const blocking = plan.issues.find((issue) => issue.severity === "error");
    radiusInfo = { neededCraneTons: plan.neededTons ?? 0, extraCraneLabel: extraLabel, warning: blocking?.message ?? null };
  }

  const zone = input.zoneId ? config.zones.find((candidate) => candidate.id === input.zoneId) ?? null : null;
  if (input.zoneId && !zone) {
    issues.push({ code: "zone-unknown", severity: "error", field: "zone", message: "Vald leveranszon finns inte längre i inställningarna." });
  } else if (zone) {
    if (zone.cost === null) {
      issues.push({ code: "zone-price-missing", severity: "error", field: "zone", message: `Pris för ${zone.country}, ${zone.name} är inte inlagt ännu – fyll i det under Inställningar → Räknesnurra. Summan är ofullständig.` });
    } else if (zone.cost > 0) {
      add("zone", `Leverans ${zone.country}, ${zone.name}`, { price: zone.cost, cost: zone.cost });
    }
  }
  if (input.establishmentNorth) {
    if (effectiveCrane) add("establishment", "Etableringskostnad mobilkran", withMargin(effectiveCrane.establishmentNorthCost, config));
    else issues.push({ code: "establishment-without-crane", severity: "info", field: "establishmentNorth", message: "Etablering norr gäller mobilkran och ingår inte eftersom kran är avstängd." });
  }

  const order: FreightLineCode[] = ["transport", "followVehicle", "vtl", "cityVtl", "routeCheck", "siteInspection", "siteDelivery", "permit", "crane", "craneUpgrade", "zone", "establishment"];
  lines.sort((a, b) => order.indexOf(a.code!) - order.indexOf(b.code!));
  return {
    lines,
    issues,
    requirements: { followVehicle, vtl, cityVtlMobileCrane: input.cityVtlMobileCrane && input.includeCrane, permit, routeCheck },
    crane,
    effectiveCrane,
    radiusInfo,
    zone,
    total: lines.reduce((sum, line) => sum + line.amount, 0),
    costTotal: lines.reduce((sum, line) => sum + (line.cost ?? 0), 0),
  };
}

export function calculateFreight(input: FreightCalculationInput, config: FreightCalculatorConfig): FreightCalculationResult {
  const inputIssues = validateInput(input);
  const safeInput: FreightCalculationInput = inputIssues.some((issue) => issue.code.startsWith("invalid-"))
    ? { ...input, distanceKm: 0, weightKg: 0, lengthMm: 0, widthMm: 0, heightMm: 0 }
    : input;
  const vehicleCategories = config.categories.filter((category) => !isServiceCategory(category));
  const scenarios = new Map<number, Scenario>();
  const vehicleCandidates = vehicleCategories.map((category) => {
    const reasons = possibleReasons(category, safeInput);
    const possible = reasons.length === 0;
    let total: number | null = null;
    if (possible) {
      const scenario = buildScenario(safeInput, config, category);
      scenarios.set(category.id, scenario);
      total = scenario.total;
    }
    return {
      category,
      possible,
      transportCost: Math.round(pricedTransport(category, safeInput.distanceKm, config, safeInput.widthMm).price),
      reason: reasons.length > 0 ? reasons.join(", ") : undefined,
      total,
    };
  });
  const possible = vehicleCandidates.filter((candidate) => candidate.possible);
  const selectedOverride = input.selectedCategoryId ? vehicleCandidates.find((candidate) => candidate.category.id === input.selectedCategoryId) ?? null : null;
  const cheapest = [...possible].sort((a, b) => (a.total ?? Infinity) - (b.total ?? Infinity) || a.transportCost - b.transportCost)[0] ?? null;
  const selected = selectedOverride && selectedOverride.possible ? selectedOverride : cheapest;
  const selectedCategory = selected?.category ?? null;
  const scenario = selectedCategory ? scenarios.get(selectedCategory.id) ?? null : null;
  const categoryOverrideWarning =
    selectedOverride && !selectedOverride.possible
      ? `Vald fordonskategori kan inte användas för lasten (${selectedOverride.reason}). Rekommendationen används istället.`
      : null;

  const issues: CalcIssue[] = [...inputIssues];
  if (categoryOverrideWarning) issues.push({ code: "category-override", severity: "warning", field: "category", message: categoryOverrideWarning });
  if (input.selectedCategoryId && !selectedOverride) issues.push({ code: "category-unknown", severity: "warning", field: "category", message: "Vald fordonskategori finns inte längre. Rekommendationen används istället." });
  const warning = selectedCategory ? null : "Angiven vikt eller mått överskrider tillåtna värden. Kontakta JK Projektlogistik AB.";
  if (warning && !inputIssues.some((issue) => issue.severity === "error")) issues.push({ code: "no-vehicle", severity: "error", field: "category", message: warning });
  if (scenario) issues.push(...scenario.issues);

  const total = scenario?.total ?? 0;
  const costTotal = scenario?.costTotal ?? 0;
  const zoneIssue = scenario?.issues.find((issue) => issue.code === "zone-price-missing" || issue.code === "zone-unknown");
  return {
    selectedCategory,
    vehicleCandidates,
    warning,
    categoryOverrideWarning,
    requirements: scenario?.requirements ?? { followVehicle: false, vtl: false, cityVtlMobileCrane: false, permit: false, routeCheck: false },
    crane: scenario?.crane ?? null,
    lines: scenario?.lines ?? [],
    zone: scenario?.zone ?? null,
    zoneWarning: zoneIssue?.message ?? null,
    radiusInfo: scenario?.radiusInfo ?? null,
    effectiveCrane: scenario?.effectiveCrane ?? null,
    issues,
    complete: !issues.some((issue) => issue.severity === "error"),
    total,
    costTotal,
    profit: total - costTotal,
    marginPercent: total > 0 ? ((total - costTotal) / total) * 100 : null,
  };
}
