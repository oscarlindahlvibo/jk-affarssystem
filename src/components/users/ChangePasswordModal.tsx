import { useState } from "react";
import { createClient } from "@supabase/supabase-js";
import { Button } from "../ui/Button";
import { Field, inputClass } from "../ui/Field";
import { Modal } from "../ui/Modal";
import { supabase, supabaseAnonKey, supabaseUrl } from "../../lib/supabase";
import { useAuth } from "../../lib/auth";

// Byt lösenord som inloggad – kräver nuvarande lösenord, ingen e-post inblandad.
export function ChangePasswordModal({ onClose }: { onClose: () => void }) {
  const { userEmail } = useAuth();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!supabase || !supabaseUrl || !supabaseAnonKey || !userEmail) {
      setError("Det går inte att byta lösenord i det här läget.");
      return;
    }
    if (next.length < 12) return setError("Det nya lösenordet måste innehålla minst 12 tecken.");
    if (next !== confirmation) return setError("De nya lösenorden stämmer inte överens.");
    if (next === current) return setError("Det nya lösenordet måste skilja sig från det nuvarande.");

    setSaving(true);
    setError(null);
    // Kontrollera nuvarande lösenord med en separat klient så den ordinarie sessionen inte påverkas.
    const verifier = createClient(supabaseUrl, supabaseAnonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { error: verifyError } = await verifier.auth.signInWithPassword({ email: userEmail, password: current });
    if (verifyError) {
      setSaving(false);
      setError("Nuvarande lösenord stämmer inte.");
      return;
    }
    const { error: updateError } = await supabase.auth.updateUser({ password: next });
    setSaving(false);
    if (updateError) {
      setError(updateError.message);
      return;
    }
    setDone(true);
  }

  return (
    <Modal open onClose={() => !saving && onClose()} title="Byt lösenord">
      {done ? (
        <div className="space-y-4">
          <p className="text-sm text-slate-700">Ditt lösenord är ändrat. Använd det nya nästa gång du loggar in.</p>
          <div className="flex justify-end border-t border-border pt-4"><Button type="button" onClick={onClose}>Klar</Button></div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <Field label="Nuvarande lösenord">
            <input required autoComplete="current-password" type="password" className={inputClass} value={current} onChange={(e) => setCurrent(e.target.value)} />
          </Field>
          <Field label="Nytt lösenord">
            <input required minLength={12} autoComplete="new-password" type="password" className={inputClass} value={next} onChange={(e) => setNext(e.target.value)} />
          </Field>
          <Field label="Upprepa nytt lösenord">
            <input required minLength={12} autoComplete="new-password" type="password" className={inputClass} value={confirmation} onChange={(e) => setConfirmation(e.target.value)} />
          </Field>
          <p className="text-xs text-slate-500">Minst 12 tecken. Använd gärna en lösenordshanterare.</p>
          {error && <p className="text-sm text-red-600">{error}</p>}
          <div className="flex justify-end gap-2 border-t border-border pt-4">
            <Button type="button" variant="secondary" disabled={saving} onClick={onClose}>Avbryt</Button>
            <Button type="submit" disabled={saving}>{saving ? "Sparar..." : "Byt lösenord"}</Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
