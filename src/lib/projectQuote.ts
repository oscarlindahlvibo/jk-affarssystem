import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";

export const QUOTE_CATEGORIES = ["Transport", "Avlyft", "VTL", "Följebil", "Rekning", "Övriga kostnader"] as const;
export type QuoteCategory = (typeof QUOTE_CATEGORIES)[number];

export interface QuoteLine {
  id: string;
  category: QuoteCategory;
  /** Fritext som visas på offerten. Tom = kategorins namn. */
  description: string;
  /** JK:s kostnad (internt, visas aldrig för kunden). */
  cost: number | null;
  /** Utpris till kunden. */
  price: number | null;
}

export interface ProjectQuoteData {
  lines: QuoteLine[];
  valid_days: number;
  notes: string;
}

export function defaultQuote(): ProjectQuoteData {
  return { lines: QUOTE_CATEGORIES.map((category) => ({ id: crypto.randomUUID(), category, description: "", cost: null, price: null })), valid_days: 30, notes: "" };
}

export function quoteTotals(lines: QuoteLine[]) {
  const cost = lines.reduce((sum, line) => sum + (line.cost ?? 0), 0);
  const price = lines.reduce((sum, line) => sum + (line.price ?? 0), 0);
  return { cost, price, profit: price - cost, marginPercent: price > 0 ? ((price - cost) / price) * 100 : null };
}

function kr(value: number) {
  return `${Math.round(value).toLocaleString("sv-SE").replace(/[  ]/g, " ")} kr`;
}

function safe(text: string) {
  return text.replace(/[^ -~ -ÿ–—·€]/g, "?").replace(/ /g, " ");
}

function wrap(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const out: string[] = [];
  for (const paragraph of safe(text).split(/\n/)) {
    let current = "";
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const next = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) > maxWidth && current) { out.push(current); current = word; } else current = next;
    }
    out.push(current);
  }
  return out;
}

export interface QuotePdfInfo {
  quoteNumber: string;
  projectNumber: string;
  projectName: string;
  customerName: string | null;
  customerReference: string | null;
  route: string | null;
  cargo: string[];
  createdBy: string;
  date: Date;
  validDays: number;
  notes: string;
}

// Offerten innehåller ENDAST utpriser. Kostnadsfältet läses aldrig här.
export async function createQuotePdf(info: QuotePdfInfo, lines: QuoteLine[]): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const left = 50, right = 545;
  const ink = rgb(0.1, 0.13, 0.2), muted = rgb(0.4, 0.45, 0.53), rule = rgb(0.8, 0.84, 0.9);
  let page!: PDFPage;
  let y = 0;

  const header = () => {
    page = pdf.addPage([595, 842]);
    page.drawRectangle({ x: 0, y: 770, width: 595, height: 72, color: rgb(0.06, 0.11, 0.19) });
    page.drawText("JK Projektlogistik", { x: left, y: 806, size: 18, font: bold, color: rgb(1, 1, 1) });
    page.drawText("Offert", { x: left, y: 786, size: 11, font: regular, color: rgb(0.99, 0.73, 0.45) });
    y = 740;
  };
  const text = (value: string, opts: { x?: number; size?: number; font?: PDFFont; color?: ReturnType<typeof rgb> } = {}) =>
    page.drawText(safe(value), { x: opts.x ?? left, y, size: opts.size ?? 10, font: opts.font ?? regular, color: opts.color ?? ink });
  const ensure = (space: number) => { if (y - space < 60) header(); };
  header();

  const valid = new Date(info.date);
  valid.setDate(valid.getDate() + info.validDays);
  const fmt = (d: Date) => new Intl.DateTimeFormat("sv-SE", { dateStyle: "long" }).format(d);
  const meta: Array<[string, string]> = [
    ["Offertnummer", info.quoteNumber],
    ["Datum", fmt(info.date)],
    ["Giltig till", fmt(valid)],
    ["Kund", info.customerName ?? "–"],
    ...(info.customerReference ? [["Er referens", info.customerReference] as [string, string]] : []),
    ["Projekt", `${info.projectNumber} – ${info.projectName}`],
    ...(info.route ? [["Sträcka", info.route] as [string, string]] : []),
    ["Kontaktperson hos JK", info.createdBy],
  ];
  for (const [label, value] of meta) {
    for (const [i, line] of wrap(value, regular, 10, right - 190).entries()) {
      ensure(14);
      if (i === 0) text(label, { color: muted });
      text(line, { x: 190, font: bold });
      y -= 14;
    }
  }
  if (info.cargo.length > 0) {
    y -= 8;
    ensure(30);
    text("Gods", { font: bold, size: 12 });
    y -= 16;
    for (const row of info.cargo) for (const line of wrap(row, regular, 10, right - left)) { ensure(14); text(line); y -= 14; }
  }

  y -= 14;
  ensure(40);
  text("Pris", { font: bold, size: 12 });
  y -= 8;
  page.drawLine({ start: { x: left, y }, end: { x: right, y }, thickness: 0.7, color: rule });
  y -= 16;
  const priced = lines.filter((line) => (line.price ?? 0) !== 0);
  for (const line of priced) {
    const label = line.description.trim() || line.category;
    const amount = kr(line.price ?? 0);
    const wrapped = wrap(label, regular, 10, right - left - 110);
    ensure(wrapped.length * 14 + 4);
    wrapped.forEach((part, i) => {
      text(part);
      if (i === 0) text(amount, { x: right - bold.widthOfTextAtSize(amount, 10), font: bold });
      y -= 14;
    });
    y -= 2;
  }
  const net = priced.reduce((sum, line) => sum + (line.price ?? 0), 0);
  const vat = net * 0.25;
  ensure(90);
  page.drawLine({ start: { x: left, y: y + 8 }, end: { x: right, y: y + 8 }, thickness: 0.7, color: rule });
  y -= 8;
  for (const [label, value, strong] of [["Summa exkl. moms", net, true], ["Moms 25 %", vat, false], ["Att betala inkl. moms", net + vat, true]] as const) {
    const amount = kr(value);
    const font = strong ? bold : regular;
    text(label, { font, size: strong ? 11 : 10 });
    text(amount, { x: right - font.widthOfTextAtSize(amount, strong ? 11 : 10), font, size: strong ? 11 : 10 });
    y -= 17;
  }

  if (info.notes.trim()) {
    y -= 10;
    ensure(40);
    text("Villkor och anmärkningar", { font: bold, size: 11 });
    y -= 15;
    for (const line of wrap(info.notes, regular, 9.5, right - left)) { ensure(13); text(line, { size: 9.5 }); y -= 13; }
  }
  y -= 14;
  for (const line of wrap(`Offerten gäller i ${info.validDays} dagar från offertdatum. Priserna avser transport enligt ovan och gäller under förutsättning att uppgifterna om gods, mått, vikt och sträcka stämmer.`, regular, 8.5, right - left)) {
    ensure(12); text(line, { size: 8.5, color: muted }); y -= 12;
  }
  return pdf.save();
}
