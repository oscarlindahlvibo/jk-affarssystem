/**
 * Schematisk sidovy av ett lyft: kranens svängcentrum, lastens radie och krokhöjd.
 * Skissen visar geometrin för de mått som matats in. Bommens form och kapaciteten är inte hämtad från någon viss kran.
 */
export function CraneLiftDiagram({
  radiusM,
  hookHeightM,
  weightT,
  craneTons,
  maxRadiusM,
}: {
  radiusM: number;
  hookHeightM: number | null;
  weightT: number;
  craneTons: number | null;
  maxRadiusM: number;
}) {
  const W = 360;
  const H = 210;
  const ground = 170;
  const pivotX = 56;
  const scaleX = (W - pivotX - 40) / Math.max(maxRadiusM, radiusM, 10);
  const hook = hookHeightM && hookHeightM > 0 ? hookHeightM : Math.max(radiusM * 0.55, 6);
  const maxHeight = ground - 24;
  const scaleY = Math.min(scaleX, maxHeight / Math.max(hook + 3, 8));
  const loadX = pivotX + radiusM * scaleX;
  const hookY = ground - hook * scaleY;
  const pivotY = ground - 14;
  const title = `Schematisk lyftgeometri: radie ${radiusM} meter${hookHeightM ? `, krokhöjd ${hookHeightM} meter` : ""}${weightT > 0 ? `, last ${weightT} ton` : ""}`;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={title} className="h-auto w-full">
      <title>{title}</title>
      <defs>
        <pattern id="ground-hatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="8" stroke="#cbd5e1" strokeWidth="1" />
        </pattern>
      </defs>
      <rect x="0" y={ground} width={W} height={H - ground} fill="url(#ground-hatch)" />
      <line x1="0" y1={ground} x2={W} y2={ground} stroke="#64748b" strokeWidth="1.5" />
      {/* kranbil */}
      <rect x={pivotX - 30} y={ground - 22} width="60" height="14" rx="3" fill="#1e3352" />
      <circle cx={pivotX - 16} cy={ground - 6} r="6" fill="#0b1424" />
      <circle cx={pivotX + 16} cy={ground - 6} r="6" fill="#0b1424" />
      <circle cx={pivotX} cy={pivotY} r="4" fill="#ea7c2c" />
      {/* bom */}
      <line x1={pivotX} y1={pivotY} x2={loadX} y2={hookY - 6} stroke="#ea7c2c" strokeWidth="5" strokeLinecap="round" />
      {/* lina och last */}
      <line x1={loadX} y1={hookY - 6} x2={loadX} y2={hookY + 6} stroke="#334155" strokeWidth="1.5" />
      <rect x={loadX - 14} y={hookY + 6} width="28" height="18" rx="2" fill="#16263f" />
      <text x={loadX} y={hookY + 19} textAnchor="middle" fontSize="9" fill="#fff" fontWeight="600">{weightT > 0 ? `${weightT} t` : ""}</text>
      {/* radiemått */}
      <line x1={pivotX} y1={ground + 14} x2={loadX} y2={ground + 14} stroke="#334155" strokeWidth="1" />
      <line x1={pivotX} y1={ground + 9} x2={pivotX} y2={ground + 19} stroke="#334155" strokeWidth="1" />
      <line x1={loadX} y1={ground + 9} x2={loadX} y2={ground + 19} stroke="#334155" strokeWidth="1" />
      <line x1={pivotX} y1={pivotY} x2={pivotX} y2={ground + 9} stroke="#94a3b8" strokeDasharray="3 3" />
      <line x1={loadX} y1={hookY + 24} x2={loadX} y2={ground + 9} stroke="#94a3b8" strokeDasharray="3 3" />
      <text x={(pivotX + loadX) / 2} y={ground + 28} textAnchor="middle" fontSize="11" fill="#334155" fontWeight="600">Radie {radiusM} m</text>
      {/* höjdmått */}
      {hookHeightM ? (
        <>
          <line x1={loadX + 24} y1={ground} x2={loadX + 24} y2={hookY} stroke="#334155" strokeWidth="1" />
          <line x1={loadX + 19} y1={hookY} x2={loadX + 29} y2={hookY} stroke="#334155" strokeWidth="1" />
          <text x={loadX + 30} y={(ground + hookY) / 2} fontSize="10" fill="#334155" dominantBaseline="middle">{hookHeightM} m</text>
        </>
      ) : null}
      {craneTons ? (
        <text x="8" y="16" fontSize="11" fill="#334155" fontWeight="600">Kranklass ≈ {craneTons} ton</text>
      ) : null}
    </svg>
  );
}
