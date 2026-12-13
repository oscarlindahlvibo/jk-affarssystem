import type { FreightZone } from "../../lib/freightCalculator";
import { NORDIC_CONTEXT_PATH, NORDIC_MAP_VIEWBOX, NORDIC_REGIONS } from "../../lib/nordicMapData";

// Kartan bygger på Natural Earth (public domain), förenklad för webben. Länen/regionerna är fasta byggstenar;
// vilken zon varje län tillhör bestämmer man själv i Inställningar → Räknesnurra.
const ZONE_COLORS = ["#7dd3fc", "#86efac", "#fcd34d", "#f9a8d4", "#c4b5fd", "#fdba74", "#5eead4", "#a5b4fc"];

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

  return (
    <svg viewBox={NORDIC_MAP_VIEWBOX} role="img" aria-label="Karta över Norden med leveranszoner" className="mx-auto h-auto w-full max-w-[340px] rounded-lg bg-sky-50">
      <path d={NORDIC_CONTEXT_PATH} fill="#e2e8f0" stroke="#cbd5e1" strokeWidth={0.8} strokeLinejoin="round" />
      {Object.entries(NORDIC_REGIONS).map(([key, region]) => {
        const zone = zoneOf.get(key);
        const selected = Boolean(zone && zone.id === (editing ? editingZoneId : selectedId));
        const clickable = editing || Boolean(zone && onSelect);
        const fill = selected ? "#f97316" : zone ? colorOf(zone) : "#f1f5f9";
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
            stroke={zone ? "#475569" : "#94a3b8"}
            strokeWidth={0.7}
            strokeLinejoin="round"
            role={clickable ? "button" : undefined}
            tabIndex={clickable ? 0 : undefined}
            aria-label={title}
            aria-pressed={clickable ? selected : undefined}
            className={clickable ? "cursor-pointer outline-none transition-opacity hover:opacity-75 focus-visible:stroke-orange-600" : ""}
            onClick={clickable ? activate : undefined}
            onKeyDown={clickable ? (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); activate(); } } : undefined}
          >
            <title>{title}</title>
          </path>
        );
      })}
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
  );
}
