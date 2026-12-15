import { useRef, useState, type DragEvent } from "react";
import { FileUp, Loader2, Sparkles } from "lucide-react";
import { isSupabaseConfigured } from "../../lib/supabase";
import { extractPdfRows, parseLtcOrder, rowsToText, type ParsedLtcItem, type ParsedLtcOrder } from "../../lib/ltcParse";
import {
  analyzePdfForAi, estimateAiCost, fetchAiQuote, interpretWithAi, mapAiOrderToParsed, needsAiFallback, renderPdfPages, type AiQuote,
} from "../../lib/aiInterpretation";
import { Button } from "../ui/Button";

export interface CalcCargo {
  id: string;
  description: string;
  quantity: number | null;
  length_m: number | null;
  width_m: number | null;
  height_m: number | null;
  weight_ton: number | null;
}

export function itemsToCargo(items: ParsedLtcItem[]): CalcCargo[] {
  return items.map((item) => ({
    id: crypto.randomUUID(),
    description: item.typeName ?? item.goodsMark ?? "Gods",
    quantity: item.quantity,
    length_m: item.length_m,
    width_m: item.width_m,
    height_m: item.height_m,
    weight_ton: item.weight_ton,
  }));
}

interface AiOffer {
  file: File;
  pageNumbers: number[];
  pages: number;
  totalPages: number;
  quote: AiQuote;
}

// Släpp en LTC/order-PDF för att fylla i godsrader i räknesnurran utan att skapa ett projekt.
// Vanlig textläsning först; AI-tolkning (debiteras per sida) erbjuds när texten saknas eller blev fel.
/** Leveransadressen ur dokumentet som en sökbar text, eller null om den saknas. */
export function deliveryQuery(order: ParsedLtcOrder | undefined): string | null {
  if (!order) return null;
  const parts = [order.deliveryAddress, [order.deliveryPostnr, order.deliveryCity].filter(Boolean).join(" "), order.deliveryCountry].filter((part): part is string => Boolean(part && part.trim()));
  return parts.length > 0 ? parts.join(", ") : null;
}

/** Avsändar-/lastningsadressen ur dokumentet som en sökbar text, eller null om den saknas. */
export function loadingQuery(order: ParsedLtcOrder | undefined): string | null {
  if (!order) return null;
  const parts = [order.senderAddress, [order.senderPostnr, order.senderCity].filter(Boolean).join(" "), order.senderCountry].filter((part): part is string => Boolean(part && part.trim()));
  return parts.length > 0 ? parts.join(", ") : null;
}

export function LtcDropZone({ onCargo, allowAi }: { onCargo: (cargo: CalcCargo[], fileName: string, delivery: string | null, loading: string | null) => void; allowAi: boolean }) {
  const [dragging, setDragging] = useState(false);
  const depth = useRef(0);
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [offer, setOffer] = useState<AiOffer | null>(null);
  const [lastFile, setLastFile] = useState<File | null>(null);
  const requestIds = useRef(new Map<string, string>());

  async function prepareAi(file: File, reason: string) {
    if (!allowAi || !isSupabaseConfigured) {
      setMessage(`${reason} Fyll i uppgifterna manuellt.`);
      return;
    }
    try {
      const [quote, analysis] = await Promise.all([fetchAiQuote(), analyzePdfForAi(file).catch(() => ({ total: 1, send: [1] }))]);
      if (analysis.send.length > quote.max_pages_per_request) {
        setMessage(`${reason} Dokumentet har ${analysis.send.length} sidor och kan inte AI-tolkas (högst ${quote.max_pages_per_request}). Fyll i uppgifterna manuellt.`);
        return;
      }
      setMessage(reason);
      setOffer({ file, pageNumbers: analysis.send, pages: analysis.send.length, totalPages: analysis.total, quote });
    } catch (error) {
      setMessage(`${reason} AI-tolkning är inte tillgänglig just nu${error instanceof Error && error.message ? ` (${error.message.slice(0, 100)})` : ""}.`);
    }
  }

  async function handleFile(file: File) {
    setOffer(null);
    setMessage(null);
    setLastFile(file);
    if (!(file.type === "application/pdf" || /\.pdf$/i.test(file.name))) {
      setMessage(`${file.name} är inte en PDF.`);
      return;
    }
    setBusy("Läser dokumentet…");
    try {
      const rows = await extractPdfRows(file);
      const parsed = parseLtcOrder(rowsToText(rows));
      if (needsAiFallback(rows, parsed)) {
        await prepareAi(file, "Dokumentet saknar läsbar text.");
        return;
      }
      if (parsed.items.length === 0) {
        await prepareAi(file, "Hittade inga godsrader i dokumentet.");
        return;
      }
      onCargo(itemsToCargo(parsed.items), file.name, deliveryQuery(parsed), loadingQuery(parsed));
      setMessage(`${parsed.items.length} godsrader inlästa från ${file.name}. Kontrollera måtten.`);
    } catch {
      await prepareAi(file, "Dokumentet kunde inte läsas som PDF.");
    } finally {
      setBusy(null);
    }
  }

  async function runAi(file: File, pageNumbers: number[], quote: AiQuote) {
    setBusy("AI läser dokumentet…");
    setOffer(null);
    try {
      const images = await renderPdfPages(file, quote.max_pages_per_request, pageNumbers);
      if (!requestIds.current.has(file.name + file.size)) requestIds.current.set(file.name + file.size, crypto.randomUUID());
      const result = await interpretWithAi(file, images, requestIds.current.get(file.name + file.size)!);
      const mapped = result.orders.map((order) => mapAiOrderToParsed(order, result.raw_text ?? ""));
      const items = mapped.flatMap((order) => order.items);
      if (items.length === 0) {
        setMessage("AI hittade inga godsrader. Fyll i uppgifterna manuellt.");
        return;
      }
      onCargo(itemsToCargo(items), file.name, deliveryQuery(mapped.find((order) => deliveryQuery(order))), loadingQuery(mapped.find((order) => loadingQuery(order))));
      setMessage(`AI-tolkade ${result.pages} ${result.pages === 1 ? "sida" : "sidor"} och hittade ${items.length} godsrader. Kontrollera alla uppgifter noga.`);
    } catch (error) {
      setMessage(`${error instanceof Error && error.message ? error.message : "AI-tolkningen misslyckades."} Ingen debitering har gjorts.`);
    } finally {
      setBusy(null);
    }
  }

  function onDrop(event: DragEvent) {
    event.preventDefault();
    depth.current = 0;
    setDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) void handleFile(file);
  }

  const cost = offer ? estimateAiCost(offer.pages, offer.quote) : null;

  return (
    <div className="space-y-2">
      <div
        onDragEnter={(event) => { event.preventDefault(); depth.current += 1; setDragging(true); }}
        onDragLeave={() => { depth.current -= 1; if (depth.current <= 0) { depth.current = 0; setDragging(false); } }}
        onDragOver={(event) => event.preventDefault()}
        onDrop={onDrop}
        className={`flex flex-col items-center gap-1 rounded-lg border-2 border-dashed px-4 py-4 text-center text-sm transition-colors ${dragging ? "border-orange-400 bg-orange-50" : "border-border bg-slate-50"}`}
      >
        {busy ? (
          <span className="flex items-center gap-2 text-slate-600"><Loader2 size={16} className="animate-spin" /> {busy}</span>
        ) : (
          <>
            <FileUp size={20} className="text-slate-400" />
            <span className="text-slate-700">Släpp ett LTC-/orderblad (PDF) här för att fylla i godset automatiskt</span>
            <button type="button" className="text-xs font-medium text-orange-600 hover:text-orange-700" onClick={() => input.current?.click()}>
              eller välj fil
            </button>
            <input ref={input} type="file" accept="application/pdf,.pdf" className="hidden" onChange={(event) => { const file = event.target.files?.[0]; if (file) void handleFile(file); event.target.value = ""; }} />
          </>
        )}
      </div>
      {message && <p className="text-xs text-slate-600">{message}</p>}
      {offer && cost && (
        <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <p>
            <Sparkles size={14} className="mr-1 inline" />
            Tolka {offer.file.name} ({offer.pages} {offer.pages === 1 ? "sida" : "sidor"}) med AI? Kostnad ca {cost.exVat.toLocaleString("sv-SE")} kr exkl. moms ({cost.total.toLocaleString("sv-SE")} kr inkl. moms).
          </p>
          <div className="flex gap-2">
            <Button type="button" onClick={() => void runAi(offer.file, offer.pageNumbers, offer.quote)}>Tolka med AI</Button>
            <Button type="button" variant="secondary" onClick={() => setOffer(null)}>Nej, fyller i själv</Button>
          </div>
        </div>
      )}
      {!offer && !busy && lastFile && allowAi && isSupabaseConfigured && message && message.includes("inlästa") && (
        <button type="button" className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-700" onClick={() => void prepareAi(lastFile, "Tolkar om med AI.")}>
          <Sparkles size={12} /> Blev det fel? Tolka om med AI
        </button>
      )}
    </div>
  );
}
