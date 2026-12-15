import type { FreightZone } from "./freightCalculator";
import { NORDIC_REGIONS } from "./nordicMapData";

export interface PlaceProperties {
  countrycode?: string;
  state?: string;
  county?: string;
  city?: string;
  name?: string;
}

export interface ZoneDetection {
  country: "Sverige" | "Danmark" | "Norge" | "Finland";
  /** "" = Sverige (inget tillägg), annars zonens id. null = landet hittades men inte zonen. */
  zoneId: string | null;
  place: string;
}

const COUNTRY_BY_CODE = { SE: "Sverige", DK: "Danmark", NO: "Norge", FI: "Finland" } as const;

function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/^region\s+/, "")
    .replace(/æ/g, "ae")
    .replace(/[øö]/g, "o")
    .replace(/[åä]/g, "a")
    .replace(/[^a-z]/g, "");
}

// Norges fylken slogs ihop 2020 och delades delvis igen 2024; kartan har de äldre fylkena.
const NORWAY_ALIASES: Record<string, string> = {
  innlandet: "no-hedmark",
  agder: "no-vest-agder",
  vestland: "no-hordaland",
  trondelag: "no-sor-trondelag",
  viken: "no-akershus",
  vestfoldogtelemark: "no-vestfold",
  tromsogfinnmark: "no-troms",
};

/** Avgör vilken leveranszon en träff från geokodningen hör till. Rena funktionen, utan nätverk. */
export function zoneForPlace(properties: PlaceProperties, zones: FreightZone[]): ZoneDetection | null {
  const country = COUNTRY_BY_CODE[(properties.countrycode ?? "").toUpperCase() as keyof typeof COUNTRY_BY_CODE];
  if (!country) return null;
  const place = [properties.name, properties.state ?? properties.county].filter(Boolean).join(", ");
  if (country === "Sverige") return { country, zoneId: "", place };

  const inCountry = zones.filter((zone) => zone.country === country);
  if (inCountry.length === 1) return { country, zoneId: inCountry[0].id, place };

  // Norge ger län i `county`, Danmark i `state`; Oslo saknar båda och hittas på ortnamnet.
  const candidates = [properties.state, properties.county, properties.city, properties.name].filter((value): value is string => Boolean(value)).map(normalize);
  let regionKey: string | undefined;
  for (const candidate of candidates) {
    regionKey = NORWAY_ALIASES[candidate] ?? Object.entries(NORDIC_REGIONS).find(([, region]) => region.country === country && normalize(region.label) === candidate)?.[0];
    if (regionKey) break;
  }
  const zone = regionKey ? inCountry.find((candidate) => candidate.regions.includes(regionKey as string)) : undefined;
  return { country, zoneId: zone?.id ?? null, place };
}

export async function detectZoneForAddress(query: string, zones: FreightZone[], signal?: AbortSignal): Promise<ZoneDetection | null> {
  const trimmed = query.trim();
  if (trimmed.length < 3) return null;
  const url = new URL("https://photon.komoot.io/api/");
  url.searchParams.set("q", trimmed);
  url.searchParams.set("limit", "5");
  const response = await fetch(url.toString(), { headers: { Accept: "application/json" }, signal });
  if (!response.ok) return null;
  const data = (await response.json()) as { features?: Array<{ properties: PlaceProperties }> };
  const feature = data.features?.find((candidate) => (candidate.properties.countrycode ?? "").toUpperCase() in COUNTRY_BY_CODE);
  return feature ? zoneForPlace(feature.properties, zones) : null;
}
