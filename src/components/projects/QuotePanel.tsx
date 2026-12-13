import { useEffect, useMemo, useState } from "react";
import { FileText, Loader2, Plus, Save, Trash2 } from "lucide-react";
import { useAuth } from "../../lib/auth";
import { useStore } from "../../data/store";
import { loadProjectQuote, saveProjectQuote } from "../../data/supabaseRepository";
import { isSupabaseConfigured } from "../../lib/supabase";
import { isCentralDriveEnabled, uploadCentralDriveFile } from "../../lib/centralDrive";
import { QUOTE_CATEGORIES, createQuotePdf, defaultQuote, quoteTotals, type ProjectQuoteData, type QuoteCategory, type QuoteLine } from "../../lib/projectQuote";
import type { Project } from "../../types";
import { Button } from "../ui/Button";
import { inputClass } from "../ui/Field";
import { Panel } from "../ui/Panel";

function num(value: string): number | null {
  if (value.trim() === "") return null;
  const parsed = Number(value.replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(parsed) ? parsed : null;
}

function money(value: number) {
  return `${Math.round(value).toLocaleString("sv-SE")} kr`;
}

function normalize(raw: { lines: unknown; valid_days?: number; notes?: string | null } | null): ProjectQuoteData {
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

const localKey = (projectId: string) => `jk-project-quote-${projectId}`;

// Offertunderlag på ekonomifliken, oberoende av räknesnurran. Kostnad är internt; PDF-offerten visar bara utpris.
export function QuotePanel({ project }: { project: Project }) {
  const { currentProfile } = useAuth();
  const { updateProjectFinance, addDocument, waitForPendingMutations } = useStore();
  const [quote, setQuote] = useState<ProjectQuoteData>(() => defaultQuote());
  const [loaded, setLoaded] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [status, setStatus] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState<"save" | "pdf" | null>(null);

  useEffect(() => {
    let active = true;
    const read = isSupabaseConfigured
      ? loadProjectQuote(project.id)
      : Promise.resolve(JSON.parse(window.localStorage.getItem(localKey(project.id)) ?? "null"));
    read
      .then((raw) => { if (active) { setQuote(normalize(raw)); setLoaded(true); } })
      .catch((error) => { if (active) { setStatus({ kind: "error", text: error instanceof Error ? error.message : "Kunde inte läsa offertunderlaget." }); setLoaded(true); } });
    return () => { active = false; };
  }, [project.id]);

  const totals = useMemo(() => quoteTotals(quote.lines), [quote.lines]);

  function update(patch: Partial<ProjectQuoteData>) {
    setQuote((prev) => ({ ...prev, ...patch }));
    setDirty(true);
    setStatus(null);
  }
  function updateLine(id: string, patch: Partial<QuoteLine>) {
    update({ lines: quote.lines.map((line) => (line.id === id ? { ...line, ...patch } : line)) });
  }

  async function persist() {
    if (isSupabaseConfigured) {
      if (!currentProfile) throw new Error("Du måste vara inloggad.");
      await saveProjectQuote(project.org_id, project.id, quote, currentProfile.id);
    } else {
      window.localStorage.setItem(localKey(project.id), JSON.stringify(quote));
    }
    setDirty(false);
  }

  async function save() {
    setBusy("save");
    try {
      await persist();
      setStatus({ kind: "ok", text: "Offertunderlaget är sparat." });
    } catch (error) {
      setStatus({ kind: "error", text: error instanceof Error ? error.message : "Kunde inte spara." });
    } finally {
      setBusy(null);
    }
  }

  async function createPdf() {
    if (totals.price <= 0) {
      setStatus({ kind: "error", text: "Fyll i minst ett utpris innan du skapar offerten." });
      return;
    }
    setBusy("pdf");
    setStatus(null);
    try {
      await persist();
      const now = new Date();
      const loading = project.locations?.find((location) => location.type === "lastning");
      const unloading = project.locations?.find((location) => location.type === "lossning");
      const stamp = now.toISOString().slice(0, 10);
      const bytes = await createQuotePdf(
        {
          quoteNumber: `${project.project_number}-${stamp.replaceAll("-", "")}`,
          projectNumber: project.project_number,
          projectName: project.name,
          customerName: project.customer?.company_name ?? null,
          customerReference: project.customer_reference ?? null,
          route: loading && unloading ? `${loading.name} → ${unloading.name}` : null,
          cargo: (project.cargo_items ?? []).map((item) => {
            const size = [item.length_m, item.width_m, item.height_m].every((v) => v) ? `${item.length_m}×${item.width_m}×${item.height_m} m` : null;
            return [`${item.quantity && item.quantity > 1 ? `${item.quantity} st ` : ""}${item.description}`, size, item.weight_ton ? `${item.weight_ton} ton` : null].filter(Boolean).join(", ");
          }),
          createdBy: currentProfile?.full_name ?? "JK Projektlogistik",
          date: now,
          validDays: quote.valid_days,
          notes: quote.notes,
        },
        quote.lines
      );
      const fileName = `Offert ${project.project_number} ${stamp}.pdf`;
      const file = new File([bytes as BlobPart], fileName, { type: "application/pdf" });
      let storagePath: string | null = null;
      let fileUrl: string | null = null;
      let driveFileId: string | null = null;
      if (isCentralDriveEnabled) {
        const uploaded = await uploadCentralDriveFile(file, project.id);
        storagePath = `drive:${uploaded.id}`;
        fileUrl = uploaded.webViewLink;
        driveFileId = uploaded.id;
      } else if (isSupabaseConfigured) {
        throw new Error("Google Drive är inte aktiverat, så offerten kan inte sparas i projektets dokument.");
      } else {
        fileUrl = URL.createObjectURL(file);
      }
      addDocument(project.id, {
        file_name: fileName, file_type: "pdf", category: "Offert", storage_path: storagePath, file_url: fileUrl, file_size: file.size,
        drive_file_id: driveFileId, uploaded_at: now.toISOString(), uploaded_by: currentProfile?.full_name ?? "Okänd",
        visibility: "internal", comment: "Offert skapad på ekonomifliken. Innehåller bara utpriser.",
      });
      updateProjectFinance(project.id, { price: Math.round(totals.price), cost: Math.round(totals.cost) });
      await waitForPendingMutations();
      const localUrl = URL.createObjectURL(file);
      const link = document.createElement("a");
      link.href = localUrl;
      link.download = fileName;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(localUrl), 10000);
      setStatus({ kind: "ok", text: `${fileName} skapades och sparades i projektets dokument. Projektets pris och kostnad är uppdaterade.` });
    } catch (error) {
      setStatus({ kind: "error", text: error instanceof Error ? error.message : "Offerten kunde inte skapas." });
    } finally {
      setBusy(null);
    }
  }

  return (
    <Panel title="Offert" collapsible defaultOpen={false} storageKey="project-quote" summary={totals.price > 0 ? money(totals.price) : undefined}>
      {!loaded ? (
        <p className="text-sm text-slate-500">Läser offertunderlaget…</p>
      ) : (
        <div className="space-y-4">
          <p className="text-xs text-slate-500">
            Fyll i kostnad (vad det kostar JK) och utpris (vad kunden betalar) per post. Kostnaden är bara intern: offerten (PDF) visar enbart utpriserna.
          </p>
          <div className="space-y-2">
            {quote.lines.map((line) => (
              <div key={line.id} className="rounded-lg border border-border p-2.5">
                <div className="flex items-center gap-2">
                  <select aria-label="Post" className={inputClass} value={line.category} onChange={(e) => updateLine(line.id, { category: e.target.value as QuoteCategory })}>
                    {QUOTE_CATEGORIES.map((category) => <option key={category} value={category}>{category}</option>)}
                  </select>
                  <button type="button" aria-label="Ta bort raden" className="shrink-0 rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600" onClick={() => update({ lines: quote.lines.filter((l) => l.id !== line.id) })}>
                    <Trash2 size={14} />
                  </button>
                </div>
                <input aria-label="Text på offerten" className={`${inputClass} mt-2`} value={line.description} placeholder={`Text på offerten (${line.category})`} onChange={(e) => updateLine(line.id, { description: e.target.value })} />
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <label className="block text-xs text-slate-500">
                    Kostnad (internt)
                    <input inputMode="decimal" className={`${inputClass} mt-0.5 text-right`} value={line.cost ?? ""} placeholder="kr" onChange={(e) => updateLine(line.id, { cost: num(e.target.value) })} />
                  </label>
                  <label className="block text-xs text-slate-500">
                    Utpris
                    <input inputMode="decimal" className={`${inputClass} mt-0.5 text-right`} value={line.price ?? ""} placeholder="kr" onChange={(e) => updateLine(line.id, { price: num(e.target.value) })} />
                  </label>
                </div>
              </div>
            ))}
          </div>
          <div className="space-y-1 rounded-lg bg-slate-50 p-3 text-sm">
            <div className="flex justify-between font-semibold text-slate-800"><span>Summa utpris</span><span>{money(totals.price)}</span></div>
            <div className="flex justify-between text-slate-600"><span>Summa kostnad (internt)</span><span>{money(totals.cost)}</span></div>
            <div className="flex justify-between text-slate-600">
              <span>Vinst (internt)</span>
              <span>{money(totals.profit)}{totals.marginPercent !== null && ` · ${totals.marginPercent.toFixed(1).replace(".", ",")} %`}</span>
            </div>
          </div>
          <Button type="button" variant="secondary" onClick={() => update({ lines: [...quote.lines, { id: crypto.randomUUID(), category: "Övriga kostnader", description: "", cost: null, price: null }] })}>
            <Plus size={14} /> Lägg till rad
          </Button>

          <div className="grid grid-cols-1 gap-3">
            <label className="block text-sm">
              <span className="mb-1 block text-xs text-slate-500">Giltig i (dagar)</span>
              <input inputMode="numeric" className={inputClass} value={quote.valid_days} onChange={(e) => update({ valid_days: Math.min(365, Math.max(1, Math.round(num(e.target.value) ?? 30))) })} />
            </label>
            <label className="block text-sm">
              <span className="mb-1 block text-xs text-slate-500">Villkor och anmärkningar på offerten (valfritt)</span>
              <textarea rows={2} className={inputClass} value={quote.notes} onChange={(e) => update({ notes: e.target.value })} />
            </label>
          </div>

          {status && <p className={`text-xs ${status.kind === "ok" ? "text-green-700" : "text-red-600"}`}>{status.text}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="secondary" disabled={!dirty || busy !== null} onClick={() => void save()}>
              {busy === "save" ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />} Spara underlag
            </Button>
            <Button type="button" disabled={busy !== null} onClick={() => void createPdf()}>
              {busy === "pdf" ? <Loader2 size={14} className="animate-spin" /> : <FileText size={14} />} Skapa offert (PDF)
            </Button>
          </div>
        </div>
      )}
    </Panel>
  );
}
