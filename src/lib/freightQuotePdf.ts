import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import type { FreightCalculationInput, FreightCalculationResult } from "./freightCalculator";

export interface FreightQuoteInfo {
  projectNumber: string;
  projectName: string;
  customerName: string | null;
  route: string | null;
  createdBy: string;
  date: Date;
}

function money(value: number) {
  return `${Math.round(value).toLocaleString("sv-SE").replace(/ | /g, " ")} kr`;
}

// Standardtypsnitt klarar bara WinAnsi: byt ut tecken utanför det så att PDF:en aldrig fallerar på ett udda tecken.
function safe(text: string) {
  return text.replace(/[^ -~ -ÿ–—·€]/g, "?").replace(/ /g, " ");
}

function wrap(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const words = safe(text).split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = next;
    }
  }
  if (current) lines.push(current);
  return lines;
}

// Skapar en prisspecifikation (PDF) av räknesnurrans resultat, att spara i projektets dokument.
export async function createFreightQuotePdf(info: FreightQuoteInfo, input: FreightCalculationInput, result: FreightCalculationResult): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const page = pdf.addPage([595, 842]);
  const left = 50;
  const right = 545;
  let y = 790;

  page.drawRectangle({ x: 0, y: 770, width: 595, height: 72, color: rgb(0.06, 0.11, 0.19) });
  page.drawText("JK Projektlogistik", { x: left, y: 806, size: 18, font: bold, color: rgb(1, 1, 1) });
  page.drawText("Prisspecifikation transport", { x: left, y: 786, size: 11, font: regular, color: rgb(0.99, 0.73, 0.45) });
  y = 740;

  const text = (value: string, opts: { x?: number; size?: number; font?: PDFFont; color?: [number, number, number] } = {}) => {
    const font = opts.font ?? regular;
    const size = opts.size ?? 10;
    page.drawText(safe(value), { x: opts.x ?? left, y, size, font, color: opts.color ? rgb(...opts.color) : rgb(0.1, 0.13, 0.2) });
  };

  const meta: Array<[string, string]> = [
    ["Projekt", `${info.projectNumber} – ${info.projectName}`],
    ["Kund", info.customerName ?? "–"],
    ["Sträcka", info.route ?? `${Math.round(input.distanceKm)} km`],
    ["Avstånd", `${Math.round(input.distanceKm)} km`],
    ["Datum", new Intl.DateTimeFormat("sv-SE", { dateStyle: "long" }).format(info.date)],
    ["Framtagen av", info.createdBy],
  ];
  for (const [label, value] of meta) {
    text(label, { color: [0.4, 0.45, 0.53] });
    for (const line of wrap(value, regular, 10, right - 160)) {
      text(line, { x: 160, font: bold });
      y -= 14;
    }
  }
  y -= 8;

  text("Last", { font: bold, size: 12 });
  y -= 16;
  const cargo = `Vikt ${Math.round(input.weightKg).toLocaleString("sv-SE").replace(/ | /g, " ")} kg · Längd ${Math.round(input.lengthMm)} mm · Bredd ${Math.round(input.widthMm)} mm · Höjd ${Math.round(input.heightMm)} mm`;
  text(cargo);
  y -= 14;
  if (result.selectedCategory) {
    text(`Ekipage: Kategori ${result.selectedCategory.id}, ${result.selectedCategory.name}`);
    y -= 14;
  }
  const extras = [
    result.requirements.followVehicle && "Följebil",
    result.requirements.vtl && "VTL",
    result.requirements.permit && "Dispens",
    result.requirements.routeCheck && "Vägrekning",
    result.effectiveCrane && `Mobilkran ${result.effectiveCrane.label}`,
    result.zone && `Leverans ${result.zone.country}, ${result.zone.name}`,
  ].filter(Boolean) as string[];
  if (extras.length > 0) {
    for (const line of wrap(`Ingår: ${extras.join(", ")}`, regular, 10, right - left)) {
      text(line);
      y -= 14;
    }
  }
  y -= 12;

  text("Kostnader", { font: bold, size: 12 });
  y -= 8;
  page.drawLine({ start: { x: left, y }, end: { x: right, y }, thickness: 0.7, color: rgb(0.8, 0.84, 0.9) });
  y -= 16;
  for (const line of result.lines) {
    text(line.label);
    const amount = money(line.amount);
    text(amount, { x: right - bold.widthOfTextAtSize(amount, 10), font: bold });
    y -= 16;
  }
  y -= 4;
  page.drawLine({ start: { x: left, y: y + 10 }, end: { x: right, y: y + 10 }, thickness: 0.7, color: rgb(0.8, 0.84, 0.9) });
  y -= 8;
  text("Totalt (exkl. moms)", { font: bold, size: 12 });
  const total = money(result.total);
  text(total, { x: right - bold.widthOfTextAtSize(total, 12), font: bold, size: 12 });
  y -= 36;

  for (const line of wrap("Priset är beräknat med JK:s räknesnurra utifrån angivna mått, vikt och sträcka. Slutligt pris bekräftas av JK Projektlogistik.", regular, 8.5, right - left)) {
    text(line, { size: 8.5, color: [0.4, 0.45, 0.53] });
    y -= 12;
  }

  return pdf.save();
}
