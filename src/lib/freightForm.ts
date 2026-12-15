import { parseSwedishNumber, type FreightCalculationInput } from "./freightCalculator";

/** Formulärets värden som användaren skriver (vikt i ton, mått i meter). Tom sträng = ta värdet från godsraden. */
export interface FreightForm {
  distanceKm: string;
  distanceEdited: boolean;
  weightT: string;
  lengthM: string;
  widthM: string;
  heightM: string;
  categoryId: string;
  zoneId: string;
  includeCrane: boolean;
  cityVtlMobileCrane: boolean;
  siteInspection: boolean;
  siteDelivery: boolean;
  establishmentNorth: boolean;
  liftRadiusM: number;
  /** Tyngsta enskilda lyft i ton. Tomt = hela godsvikten. */
  liftWeightT: string;
  /** Lyftredskap i ton. Tomt = fordonskategorins standardbuffert. */
  liftRigT: string;
  liftCount: string;
  mode: "selected" | "all";
  cargoIndex: number;
}

export function defaultFreightForm(distanceKm = "0"): FreightForm {
  return {
    distanceKm,
    distanceEdited: false,
    weightT: "",
    lengthM: "",
    widthM: "",
    heightM: "",
    categoryId: "",
    zoneId: "",
    includeCrane: true,
    cityVtlMobileCrane: false,
    siteInspection: true,
    siteDelivery: true,
    establishmentNorth: false,
    liftRadiusM: 10,
    liftWeightT: "",
    liftRigT: "",
    liftCount: "",
    mode: "selected",
    cargoIndex: 0,
  };
}

export interface CargoDefaults {
  weightKg: number;
  lengthMm: number;
  widthMm: number;
  heightMm: number;
  /** Tyngsta enskilda kolli i kg (utan multiplikation med antal). */
  heaviestPieceKg: number;
}

/** Ogiltig text ger NaN så att motorn markerar fältet som felaktigt; tomt ger fallback. */
function field(text: string, fallback: number, scale: number): number {
  if (text.trim() === "") return fallback;
  const parsed = parseSwedishNumber(text);
  return parsed === null ? Number.NaN : parsed * scale;
}

export function formToInput(form: FreightForm, defaults: CargoDefaults): FreightCalculationInput {
  const optional = (text: string, scale: number): number | undefined => {
    if (text.trim() === "") return undefined;
    const parsed = parseSwedishNumber(text);
    return parsed === null ? Number.NaN : parsed * scale;
  };
  return {
    distanceKm: field(form.distanceKm, 0, 1),
    weightKg: field(form.weightT, defaults.weightKg, 1000),
    lengthMm: field(form.lengthM, defaults.lengthMm, 1000),
    widthMm: field(form.widthM, defaults.widthMm, 1000),
    heightMm: field(form.heightM, defaults.heightMm, 1000),
    selectedCategoryId: form.categoryId ? Number(form.categoryId) : null,
    zoneId: form.zoneId || null,
    includeCrane: form.includeCrane,
    cityVtlMobileCrane: form.cityVtlMobileCrane,
    siteInspection: form.siteInspection,
    siteDelivery: form.siteDelivery,
    establishmentNorth: form.establishmentNorth,
    liftRadiusM: form.liftRadiusM,
    liftWeightKg: optional(form.liftWeightT, 1000),
    liftRigKg: optional(form.liftRigT, 1000),
    liftCount: optional(form.liftCount, 1),
  };
}

export function isInvalidNumber(text: string): boolean {
  return text.trim() !== "" && parseSwedishNumber(text) === null;
}

/** Visar ett tal utan onödiga decimaler, med decimalkomma. */
export function formatNumber(value: number): string {
  if (!Number.isFinite(value) || value === 0) return "";
  return String(Number(value.toFixed(3))).replace(".", ",");
}
