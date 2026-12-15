import type { FreightZone } from "../../lib/freightCalculator";
import { NORDIC_CONTEXT_PATH, NORDIC_MAP_VIEWBOX, NORDIC_REGIONS } from "../../lib/nordicMapData";

// Kartan bygger på Natural Earth (public domain), förenklad för webben. Länen/regionerna är fasta byggstenar;
// vilken zon varje län tillhör bestämmer man själv i Inställningar → Räknesnurra.
const ZONE_COLORS = ["#8fbfe0", "#9fd0ae", "#e6cc88", "#e2a9c0", "#b4a8dc", "#e8b992", "#86cbbe", "#a3b1e4"];

export function NordicZoneMap({
  zones,
  selectedId,
  onSelect,
  editingZoneId,
  onAssign,
}: {
  zones: FreightZone[];
  selectedId: string | null;
  onSelect?: (zoneId: string | null) => void;
  /** Redigeringsläge: vald zon, och vad som sker när man klickar på ett län. */
  editingZoneId?: string | null;
  onAssign?: (regionKey: string) => void;
}) {
  const zoneOf = new Map<string, FreightZone>();
  zones.forEach((zone) => zone.regions.forEach((key) => zoneOf.set(key, zone)));
  const colorOf = (zone: FreightZone) => ZONE_COLORS[zones.indexOf(zone) % ZONE_COLORS.length];
  const editing = Boolean(onAssign);

  // Zonens namn skrivs ut en gång, i dess största län.
  const labelRegion = new Map<string, string>();
  for (const zone of zones) {
    const biggest = [...zone.regions].filter((key) => NORDIC_REGIONS[key]).sort((a, b) => NORDIC_REGIONS[b].d.length - NORDIC_REGIONS[a].d.length)[0];
    if (biggest) labelRegion.set(biggest, zone.id);
  }
  const shortName = (zone: FreightZone) => zone.name.replace(/^Zon (\d+) – .*/, "Zon $1");

  const activeId = editing ? editingZoneId : selectedId;
  // Vald zon ritas sist så att dess kontur ligger överst.
  const entries = Object.entries(NORDIC_REGIONS).sort(([a], [b]) => Number(zoneOf.get(a)?.id === activeId) - Number(zoneOf.get(b)?.id === activeId));

  return (
    <div className="space-y-3">
    <svg viewBox={NORDIC_MAP_VIEWBOX} role="img" aria-label="Karta över Norden med leveranszoner" className="mx-auto h-auto w-full max-w-[420px] overflow-hidden rounded-xl border border-sky-100 shadow-inner">
      <defs>
        <linearGradient id="nordic-sea" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#e6f2fb" />
          <stop offset="100%" stopColor="#cfe4f4" />
        </linearGradient>
        <filter id="nordic-shadow" x="-5%" y="-5%" width="110%" height="110%">
          <feDropShadow dx="0" dy="1.5" stdDeviation="2" floodColor="#0b1424" floodOpacity="0.18" />
        </filter>
      </defs>
      <rect width="100%" height="100%" fill="url(#nordic-sea)" />
      <path d={NORDIC_CONTEXT_PATH} fill="#e4e8ef" stroke="#c3ccd9" strokeWidth={0.7} strokeLinejoin="round" />
      <g filter="url(#nordic-shadow)">
      {entries.map(([key, region]) => {
        const zone = zoneOf.get(key);
        const selected = Boolean(zone && zone.id === (editing ? editingZoneId : selectedId));
        const clickable = editing || Boolean(zone && onSelect);
        const fill = selected ? "#f59a4d" : zone ? colorOf(zone) : "#f4f6fa";
        const title = `${region.label}${zone ? ` – ${zone.name}${zone.cost === null ? " (pris saknas)" : ` · ${zone.cost.toLocaleString("sv-SE")} kr`}` : " – ingen zon"}`;
        const activate = () => {
          if (editing) onAssign?.(key);
          else if (zone) onSelect?.(selected ? null : zone.id);
        };
        return (
          <path
            key={key}
            d={region.d}
            fill={fill}
            stroke={selected ? "#c2410c" : zone ? "#ffffff" : "#cbd5e1"}
            strokeWidth={selected ? 1.6 : 0.9}
            strokeLinejoin="round"
            role={clickable ? "button" : undefined}
            tabIndex={clickable ? 0 : undefined}
            aria-label={title}
            aria-pressed={clickable ? selected : undefined}
            className={clickable ? "cursor-pointer outline-none transition-[filter,opacity] duration-150 hover:brightness-95 focus-visible:stroke-orange-600" : ""}
            onClick={clickable ? activate : undefined}
            onKeyDown={clickable ? (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); activate(); } } : undefined}
          >
            <title>{title}</title>
          </path>
        );
      })}
      </g>
      {Array.from(labelRegion.entries()).map(([key, zoneId]) => {
        const zone = zones.find((candidate) => candidate.id === zoneId);
        if (!zone) return null;
        const [x, y] = NORDIC_REGIONS[key].at;
        const text = zone.country === "Danmark" ? zone.name.split("/")[0] : shortName(zone);
        return (
          <text key={zoneId} x={x} y={y} textAnchor="middle" fontSize={10} fontWeight={600} fill="#0f172a" stroke="#fff" strokeWidth={2.5} paintOrder="stroke" className="pointer-events-none">
            {text}
          </text>
        );
      })}
    </svg>
    {onSelect && !editing && (
      <ul className="flex flex-wrap justify-center gap-1.5" aria-label="Zoner">
        {zones.filter((zone) => zone.regions.length > 0).map((zone) => {
          const active = zone.id === selectedId;
          return (
            <li key={zone.id}>
              <button
                type="button"
                onClick={() => onSelect(active ? null : zone.id)}
                aria-pressed={active}
                className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors ${active ? "border-orange-400 bg-orange-50 text-orange-800" : "border-border bg-white text-slate-600 hover:bg-slate-50"}`}
              >
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: active ? "#f59a4d" : colorOf(zone) }} />
                {zone.name}
                <span className="tabular-nums text-slate-400">{zone.cost === null ? "pris saknas" : zone.cost === 0 ? "ingår" : `+${zone.cost.toLocaleString("sv-SE")} kr`}</span>
              </button>
            </li>
          );
        })}
      </ul>
    )}
    </div>
  );
}
