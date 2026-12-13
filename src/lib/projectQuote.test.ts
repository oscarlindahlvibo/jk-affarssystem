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
