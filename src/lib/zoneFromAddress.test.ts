import { describe, expect, it } from "vitest";
import { DEFAULT_FREIGHT_CALCULATOR_CONFIG as CONFIG } from "./freightCalculator";
import { zoneForPlace } from "./zoneFromAddress";

const zones = CONFIG.zones;

describe("zon från adress", () => {
  it("Sverige ger ingen zon", () => expect(zoneForPlace({ countrycode: "SE", state: "Skåne län" }, zones)).toMatchObject({ country: "Sverige", zoneId: "" }));
  it("Finland ger Finlandszonen", () => expect(zoneForPlace({ countrycode: "FI", state: "Nyland" }, zones)?.zoneId).toBe("fi"));
  it("dansk region matchas", () => {
    expect(zoneForPlace({ countrycode: "DK", state: "Region Hovedstaden" }, zones)?.zoneId).toBe("dk-sjalland");
    expect(zoneForPlace({ countrycode: "DK", state: "Region Midtjylland" }, zones)?.zoneId).toBe("dk-jylland");
  });
  it("norska län, även nya namn, matchas", () => {
    expect(zoneForPlace({ countrycode: "NO", state: "Oslo" }, zones)?.zoneId).toBe("no-1");
    expect(zoneForPlace({ countrycode: "NO", state: "Vestland" }, zones)?.zoneId).toBe("no-2");
    expect(zoneForPlace({ countrycode: "NO", state: "Trøndelag" }, zones)?.zoneId).toBe("no-3");
    expect(zoneForPlace({ countrycode: "NO", state: "Nordland" }, zones)?.zoneId).toBe("no-4");
  });
  it("Norge läser län ur county och Oslo ur ortnamnet", () => {
    expect(zoneForPlace({ countrycode: "NO", county: "Vestland" }, zones)?.zoneId).toBe("no-2");
    expect(zoneForPlace({ countrycode: "NO", name: "Oslo" }, zones)?.zoneId).toBe("no-1");
  });
  it("okänt län ger land men ingen zon", () => expect(zoneForPlace({ countrycode: "NO", state: "Svalbard" }, zones)).toMatchObject({ country: "Norge", zoneId: null }));
  it("annat land ger null", () => expect(zoneForPlace({ countrycode: "DE" }, zones)).toBeNull());
});
