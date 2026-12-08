import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Plus, Trash2 } from "lucide-react";
import { useSessions } from "../data/sessions";
import { Button } from "../components/ui/Button";
import { inputClass } from "../components/ui/Field";
import { Panel } from "../components/ui/Panel";

// Kategorier som personalen kan välja på stämpelklockan förutom uppdrag (t.ex. Kontor, Lager, Utbildning).
export function ActivitySettingsPage() {
  const { categories, addCategory, updateCategory, deleteCategory } = useSessions();
  const [label, setLabel] = useState("");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(action: () => Promise<void>, okText: string) {
    setBusy(true);
    setMsg(null);
    try {
      await action();
      setMsg({ ok: true, text: okText });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Åtgärden misslyckades." });
    } finally {
      setBusy(false);
    }
  }

  const sorted = [...categories].sort((a, b) => a.sort_order - b.sort_order || a.label.localeCompare(b.label, "sv"));

  return (
    <div className="space-y-6">
      <Link to="/installningar" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800"><ArrowLeft size={14} /> Inställningar</Link>
      <Panel title="Aktiviteter på stämpelklockan">
        <p className="mb-4 text-sm text-slate-600">
          När personalen stämplar in väljer de ett uppdrag eller en av kategorierna nedan. Lägg till egna kategorier, byt namn eller dölj dem. Dolda kategorier kan inte väljas på nya pass, men gamla pass behåller namnet.
        </p>
        <ul className="divide-y divide-border">
          {sorted.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-3 py-2">
              <input
                aria-label={`Namn på ${c.label}`}
                className={`${inputClass} max-w-xs`}
                value={drafts[c.id] ?? c.label}
                onChange={(e) => setDrafts({ ...drafts, [c.id]: e.target.value })}
                onBlur={() => {
                  const next = (drafts[c.id] ?? c.label).trim();
                  if (next && next !== c.label) void run(() => updateCategory(c.id, { label: next }), "Namnet sparades.");
                  else setDrafts(({ [c.id]: _ignored, ...rest }) => rest);
                }}
              />
              <label className="flex items-center gap-2 text-sm text-slate-600">
                <input type="checkbox" checked={c.active} disabled={busy} onChange={(e) => void run(() => updateCategory(c.id, { active: e.target.checked }), e.target.checked ? "Kategorin är synlig igen." : "Kategorin är dold.")} />
                Visa på stämpelklockan
              </label>
              <button
                type="button"
                aria-label={`Ta bort ${c.label}`}
                title="Ta bort"
                className="ml-auto text-slate-400 hover:text-red-600"
                onClick={() => {
                  if (window.confirm(`Ta bort kategorin "${c.label}"? Är den använd på tidigare pass går det inte, dölj den då i stället.`)) void run(() => deleteCategory(c.id), "Kategorin togs bort.");
                }}
              >
                <Trash2 size={16} />
              </button>
            </li>
          ))}
          {sorted.length === 0 && <li className="py-2 text-sm text-slate-500">Inga kategorier än.</li>}
        </ul>
        <form
          className="mt-4 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!label.trim()) return;
            void run(async () => { await addCategory(label); setLabel(""); }, "Kategorin lades till.");
          }}
        >
          <input className={`${inputClass} max-w-xs`} placeholder="Ny kategori, t.ex. Verkstad" value={label} onChange={(e) => setLabel(e.target.value)} />
          <Button type="submit" disabled={busy || !label.trim()}><Plus size={15} /> Lägg till</Button>
        </form>
        {msg && <p role={msg.ok ? "status" : "alert"} className={`mt-4 rounded-lg px-3 py-2 text-sm ${msg.ok ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"}`}>{msg.text}</p>}
      </Panel>
    </div>
  );
}
