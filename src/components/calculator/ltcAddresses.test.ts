import { describe, expect, it } from "vitest";
import { parseLtcOrder } from "../../lib/ltcParse";
import { deliveryQuery, loadingQuery } from "./LtcDropZone";

const sample = [
  "Beställning Transport",
  "Ordernr: A-1001",
  "Avsändare: Fabriken AB",
  "Industrivägen 5",
  "331 42 Värnamo",
  "Sweden",
  "Kund: Bygg AB",
  "Mottagare: Kraftbolaget AB",
  "Storgatan 12",
  "211 20 Malmö",
  "Gods:",
  "1 st Transformator 2,5 x 2 x 2,2 m 12 ton",
].join("\n");

describe("adresser ur LTC-blad", () => {
  it("gör avsändare och leverans till sökbara adresser", () => {
    const order = parseLtcOrder(sample);
    expect(loadingQuery(order)).toContain("331 42 Värnamo");
    expect(deliveryQuery(order)).toContain("211 20 Malmö");
  });
  it("ger null när adress saknas", () => {
    expect(loadingQuery(undefined)).toBeNull();
    expect(deliveryQuery(undefined)).toBeNull();
  });
});
