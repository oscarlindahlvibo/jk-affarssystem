import { useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";

const STORAGE_PREFIX = "jk-panel-open:";

function readOpen(key: string | undefined, fallback: boolean) {
  if (!key) return fallback;
  try {
    const stored = window.localStorage.getItem(STORAGE_PREFIX + key);
    return stored === null ? fallback : stored === "1";
  } catch {
    return fallback;
  }
}

/**
 * Standardruta. Med `collapsible` fälls innehållet ut/ihop genom klick på rubriken.
 * Valet sparas per `storageKey` i webbläsaren. Innehållet ligger kvar i sidan när det är hopfällt
 * (bara dolt), så osparade inmatningar i t.ex. offert och räknesnurra försvinner inte.
 */
export function Panel({
  title,
  action,
  children,
  className = "",
  collapsible = false,
  defaultOpen = true,
  storageKey,
  summary,
}: {
  title?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  collapsible?: boolean;
  defaultOpen?: boolean;
  storageKey?: string;
  /** Kort text bredvid rubriken när blocket är hopfällt, t.ex. en summa. */
  summary?: ReactNode;
}) {
  const [open, setOpen] = useState(() => readOpen(collapsible ? (storageKey ?? title) : undefined, defaultOpen));
  const expanded = !collapsible || open;

  function toggle() {
    const next = !open;
    setOpen(next);
    try {
      window.localStorage.setItem(STORAGE_PREFIX + (storageKey ?? title ?? ""), next ? "1" : "0");
    } catch {
      /* lagring ej tillgänglig, valet gäller bara den här sidvisningen */
    }
  }

  return (
    <div className={`rounded-xl border border-border bg-panel shadow-sm ${className}`}>
      {title && (
        <div className={`flex items-center justify-between gap-2 px-5 py-3.5 ${expanded ? "border-b border-border" : ""}`}>
          {collapsible ? (
            <button
              type="button"
              aria-expanded={expanded}
              onClick={toggle}
              className="-mx-1 flex min-w-0 flex-1 items-center gap-2 rounded px-1 text-left hover:text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
            >
              <ChevronDown size={16} className={`shrink-0 text-slate-400 transition-transform ${expanded ? "" : "-rotate-90"}`} />
              <h3 className="text-sm font-semibold text-slate-800">{title}</h3>
              {!expanded && summary && <span className="truncate text-xs font-normal text-slate-500">{summary}</span>}
            </button>
          ) : (
            <h3 className="text-sm font-semibold text-slate-800">{title}</h3>
          )}
          {action}
        </div>
      )}
      <div className={`p-5 ${expanded ? "" : "hidden"}`}>{children}</div>
    </div>
  );
}
