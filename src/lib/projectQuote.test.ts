import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { createQuotePdf, quoteTotals, type QuoteLine } from "./projectQuote";

const line = (category: QuoteLine["category"], cost: number | null, price: number | null): QuoteLine => ({ id: category + price, category, description: "", cost, price });
const info = { quoteNumber: "P-1", projectNumber: "P-1", projectName: "Test åäö", customerName: "Kund AB", customerReference: null, route: "A → B", cargo: ["1 st Transformator, 8 ton"], createdBy: "Jens", date: new Date("2026-12-14"), validDays: 30, notes: "" };

describe("offert", () => {
  it("summerar kostnad, utpris och marginal", () => {
    const totals = quoteTotals([line("Transport", 10000, 15000), line("Avlyft", 5000, 7500), line("VTL", null, null)]);
    expect(totals).toMatchObject({ cost: 15000, price: 22500, profit: 7500 });
    expect(totals.marginPercent).toBeCloseTo(33.33, 1);
  });
  it("skapar en PDF och hoppar över poster utan utpris", async () => {
    const bytes = await createQuotePdf(info, [line("Transport", 99999, 15000), line("Rekning", 12345, null)]);
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(1);
  });
  it("fortsätter på ny sida vid många rader", async () => {
    const many = Array.from({ length: 80 }, (_, i) => ({ ...line("Övriga kostnader", 1, 100 + i), description: `Post ${i}` }));
    expect((await PDFDocument.load(await createQuotePdf(info, many))).getPageCount()).toBeGreaterThan(1);
  });
});

import { calculateFreight, DEFAULT_FREIGHT_CALCULATOR_CONFIG } from "./freightCalculator";
import { freightResultToQuoteLines, mergeCalculatorIntoQuote } from "./freightQuoteMapping";

describe("räknesnurra → offertunderlag", () => {
  const input = { distanceKm: 300, weightKg: 12000, lengthMm: 8000, widthMm: 2600, heightMm: 3200, includeCrane: true, cityVtlMobileCrane: false, siteInspection: true, siteDelivery: false, establishmentNorth: false };
  it("grupperar per kategori och summerar kostnad och pris", () => {
    const result = calculateFreight(input, DEFAULT_FREIGHT_CALCULATOR_CONFIG);
    const lines = freightResultToQuoteLines(result);
    expect(lines.reduce((s, l) => s + (l.price ?? 0), 0)).toBe(result.total);
    expect(lines.reduce((s, l) => s + (l.cost ?? 0), 0)).toBe(result.costTotal);
    expect(lines.map((l) => l.category)).toEqual(expect.arrayContaining(["Transport", "Avlyft", "Övriga kostnader"]));
  });
  it("en ny överföring ersätter tidigare rader men behåller manuella", () => {
    const result = calculateFreight(input, DEFAULT_FREIGHT_CALCULATOR_CONFIG);
    const first = mergeCalculatorIntoQuote([{ id: "manual", category: "Övriga kostnader", description: "Egen post", cost: 100, price: 200 }], freightResultToQuoteLines(result));
    const second = mergeCalculatorIntoQuote(first, freightResultToQuoteLines(result));
    expect(second.length).toBe(first.length);
    expect(second.some((l) => l.id === "manual")).toBe(true);
  });
});
