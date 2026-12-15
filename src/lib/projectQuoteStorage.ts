import { loadProjectQuote, saveProjectQuote } from "../data/supabaseRepository";
import { isSupabaseConfigured } from "./supabase";
import { QUOTE_CATEGORIES, defaultQuote, type ProjectQuoteData, type QuoteCategory, type QuoteLine } from "./projectQuote";

export const QUOTE_UPDATED_EVENT = "jk-quote-updated";

const localKey = (projectId: string) => `jk-project-quote-${projectId}`;

export function normalizeQuote(raw: { lines: unknown; valid_days?: number; notes?: string | null } | null): ProjectQuoteData {
  if (!raw || !Array.isArray(raw.lines) || raw.lines.length === 0) return defaultQuote();
  const lines = (raw.lines as Partial<QuoteLine>[]).map((line) => ({
    id: line.id ?? crypto.randomUUID(),
    category: (QUOTE_CATEGORIES as readonly string[]).includes(line.category ?? "") ? (line.category as QuoteCategory) : "Övriga kostnader",
    description: line.description ?? "",
    cost: typeof line.cost === "number" ? line.cost : null,
    price: typeof line.price === "number" ? line.price : null,
  }));
  return { lines, valid_days: raw.valid_days ?? 30, notes: raw.notes ?? "" };
}

export async function readProjectQuote(projectId: string): Promise<ProjectQuoteData> {
  const raw = isSupabaseConfigured ? await loadProjectQuote(projectId) : JSON.parse(window.localStorage.getItem(localKey(projectId)) ?? "null");
  return normalizeQuote(raw);
}

export async function writeProjectQuote(orgId: string, projectId: string, quote: ProjectQuoteData, userId: string | null): Promise<void> {
  if (isSupabaseConfigured) {
    if (!userId) throw new Error("Du måste vara inloggad.");
    await saveProjectQuote(orgId, projectId, quote, userId);
  } else {
    window.localStorage.setItem(localKey(projectId), JSON.stringify(quote));
  }
  window.dispatchEvent(new CustomEvent(QUOTE_UPDATED_EVENT, { detail: { projectId } }));
}
