import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowDown, ArrowUp, ArrowUpDown, Plus, MapPin, Ruler, Search, Download, Upload, TriangleAlert, CheckCircle2 } from "lucide-react";
import { useStore } from "../data/store";
import { Button } from "../components/ui/Button";
import { MissingFieldsBadge } from "../components/ui/MissingFieldsBadge";
import { ProjectFormModal } from "../components/projects/NewProjectModal";
import { formatDateAndTime } from "../lib/format";
import { downloadCsv } from "../lib/csv";
import { getMissingFields, isComplete } from "../lib/validation";
import { needsFollowVehicle } from "../lib/transportRules";
import { usePermissions } from "../lib/usePermissions";
import { PROJECT_PRIORITIES, PROJECT_STATUSES, type Project, type ProjectPriority, type ProjectStatus } from "../types";
import { effectiveProjectPriority } from "../lib/projectPriority";
import { PRIORITY_STYLES, STATUS_STYLES } from "../lib/status";
import { isInWeek } from "../lib/week";
import { initialFilters, isQuickFilter, writeFilterPrefs } from "../lib/projectListFilters";

type QuickFilter =
  | "alla"
  | "nya"
  | "kundbokningar"
  | "forfragningar"
  | "planera"
  | "prioriterade"
  | "denna-vecka"
  | "nasta-vecka"
  | "nn-vecka"
  | "pa-vag"
  | "levererade"
  | "saknar-uppgifter"
  | "kraver-foljebil";

type SortKey =
  | "project"
  | "customer"
  | "cargo"
  | "loadingPlace"
  | "unloadingPlace"
  | "loadingDate"
  | "deliveryDate"
  | "length"
  | "height"
  | "width"
  | "weight"
  | "status"
  | "priority"
  | "responsible"
  | "route"
  | "followVehicle"
  | "invoice"
  | "missing";

type SortDirection = "asc" | "desc";

const SORT_STORAGE_KEY = "jk-project-list-sort";
const SORT_KEYS: SortKey[] = [
  "project", "customer", "cargo", "loadingPlace", "unloadingPlace", "loadingDate", "deliveryDate",
  "length", "width", "height", "weight", "status", "priority", "responsible", "route", "followVehicle", "invoice", "missing",
];

function readSortPreference(): { key: SortKey | null; direction: SortDirection } {
  if (typeof window === "undefined") return { key: null, direction: "asc" };
  try {
    const stored = JSON.parse(window.localStorage.getItem(SORT_STORAGE_KEY) ?? "null") as {
      key?: string;
      direction?: string;
    } | null;
    if (stored?.key && SORT_KEYS.includes(stored.key as SortKey)) {
      return {
        key: stored.key as SortKey,
        direction: stored.direction === "desc" ? "desc" : "asc",
      };
    }
  } catch {
    // En trasig lokal inställning ska inte blockera projektlistan.
  }
  return { key: null, direction: "asc" };
}

function SortableHeader({
  label,
  sortKey,
  activeKey,
  direction,
  onSort,
  centered = false,
}: {
  label: string;
  sortKey: SortKey;
  activeKey: SortKey | null;
  direction: SortDirection;
  onSort: (key: SortKey) => void;
  centered?: boolean;
}) {
  const active = activeKey === sortKey;
  const Icon = active ? (direction === "asc" ? ArrowUp : ArrowDown) : ArrowUpDown;
  return (
    <th
      className={`px-4 py-3 font-medium ${centered ? "text-center" : ""}`}
      aria-sort={active ? (direction === "asc" ? "ascending" : "descending") : "none"}
    >
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        className={`inline-flex items-center gap-1 whitespace-nowrap hover:text-slate-800 ${centered ? "justify-center" : ""}`}
      >
        {label}
        <Icon size={12} className={active ? "text-orange-600" : "text-slate-300"} />
      </button>
    </th>
  );
}

const ALL_STATUSES = "__alla";

const QUICK_FILTERS: { key: QuickFilter; label: string }[] = [
  { key: "alla", label: "Alla projekt" },
  { key: "nya", label: "Nya bokningar" },
  { key: "kundbokningar", label: "Kundbokningar" },
  { key: "forfragningar", label: "Förfrågningar" },
  { key: "planera", label: "Planera" },
  { key: "prioriterade", label: "Prioriterade" },
  { key: "denna-vecka", label: "Denna vecka" },
  { key: "nasta-vecka", label: "Nästa vecka" },
  { key: "nn-vecka", label: "NN vecka" },
  { key: "pa-vag", label: "På väg" },
  { key: "levererade", label: "Levererade" },
  { key: "saknar-uppgifter", label: "Saknar uppgifter" },
  { key: "kraver-foljebil", label: "Kräver följebil" },
];

function projectNeedsFollowVehicle(p: Project): boolean {
  return (p.cargo_items ?? []).some((cargo) => needsFollowVehicle({
    length_m: cargo.length_m ?? null,
    width_m: cargo.width_m ?? null,
    height_m: cargo.height_m ?? null,
    weight_ton: cargo.weight_ton ?? null,
  }));
}

function hasCompletedFollowVehicleOrder(p: Project): boolean {
  return (p.tasks ?? []).some((task) =>
    task.status === "Klar" &&
    (task.category === "Följebil" || task.category === "VTL" || /följebil|vägtransportledare|\bvtl\b/i.test(task.task))
  );
}

function projectHasOutstandingFollowVehicle(p: Project): boolean {
  return projectNeedsFollowVehicle(p) && !hasCompletedFollowVehicleOrder(p);
}

function matchesQuickFilter(p: Project, filter: QuickFilter): boolean {
  switch (filter) {
    case "alla":
      return true;
    case "nya":
      return p.status === "Ny bokning";
    case "kundbokningar":
      return p.booking_approval_status === "Väntar på godkännande";
    case "forfragningar":
      return p.status === "Förfrågan";
    case "planera":
      return effectiveProjectPriority(p) === "Planera";
    case "prioriterade":
      return effectiveProjectPriority(p) === "Prioriterad";
    case "denna-vecka":
      return isInWeek(p.planned_loading_date) || isInWeek(p.planned_delivery_date);
    case "nasta-vecka":
      return isInWeek(p.planned_loading_date, 1) || isInWeek(p.planned_delivery_date, 1);
    case "nn-vecka":
      return isInWeek(p.planned_loading_date, 2) || isInWeek(p.planned_delivery_date, 2);
    case "pa-vag":
      return p.status === "På väg";
    case "levererade":
      return p.status === "Levererad";
    case "saknar-uppgifter":
      return !isComplete(p);
    case "kraver-foljebil":
      return projectHasOutstandingFollowVehicle(p);
    default:
      return true;
  }
}

function projectSortValue(project: Project, key: SortKey): string | number | null {
  const cargo = project.cargo_items?.[0];
  const loading = project.locations?.find((location) => location.type === "lastning");
  const unloading = project.locations?.find((location) => location.type === "lossning");
  switch (key) {
    case "project": return project.project_number;
    case "customer": return project.customer?.company_name ?? null;
    case "cargo": return cargo?.description ?? null;
    case "loadingPlace": return loading?.name ?? null;
    case "unloadingPlace": return unloading?.name ?? null;
    case "loadingDate": return project.planned_loading_date ? `${project.planned_loading_date}T${project.planned_loading_time ?? "00:00"}` : null;
    case "deliveryDate": return project.planned_delivery_date ? `${project.planned_delivery_date}T${project.planned_delivery_time ?? "00:00"}` : null;
    case "length": return cargo?.length_m ?? null;
    case "width": return cargo?.width_m ?? null;
    case "height": return cargo?.height_m ?? null;
    case "weight": return cargo?.weight_ton ?? null;
    case "status": return PROJECT_STATUSES.indexOf(project.status);
    case "priority": {
      const priority = effectiveProjectPriority(project);
      return priority ? PROJECT_PRIORITIES.indexOf(priority) : null;
    }
    case "responsible": return project.responsible?.full_name ?? null;
    case "route": return project.measurement_link ? 1 : 0;
    case "followVehicle": return projectHasOutstandingFollowVehicle(project) ? 1 : 0;
    case "invoice": return ["Ej fakturerad", "Klar för fakturering", "Fakturerad"].indexOf(project.invoice_status);
    case "missing": return getMissingFields(project).length;
  }
}

function compareSortValues(a: string | number | null, b: string | number | null, direction: SortDirection): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  const result = typeof a === "number" && typeof b === "number"
    ? a - b
    : String(a).localeCompare(String(b), "sv", { numeric: true, sensitivity: "base" });
  return direction === "asc" ? result : -result;
}

function isArchivedOrInvoiced(project: Project): boolean {
  return ["Avbokad", "Fakturerad"].includes(project.status) || project.invoice_status === "Fakturerad";
}

function isClosedProject(project: Project): boolean {
  return ["Avbokad", "Fakturerad"].includes(project.status);
}

export function ProjectList() {
  const { projects, customers, updateProjectStatus, updateProjectPriority } = useStore();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [modalOpen, setModalOpen] = useState(false);
  const permissions = usePermissions();
  const canCreate = permissions.can("projects", "create");
  const canEdit = permissions.can("projects", "edit");

  const urlSearch = searchParams.get("sok") ?? "";
  const filterParam = searchParams.get("filter") as QuickFilter | null;
  const urlFilter = isQuickFilter(filterParam) ? filterParam : null;
  const [initial] = useState(() => initialFilters(typeof window === "undefined" ? null : window.sessionStorage, urlFilter, urlSearch));
  const [searchState, setSearchState] = useState({ urlSearch, value: urlSearch || initial.search });
  const search = searchState.urlSearch === urlSearch ? searchState.value : urlSearch;
  const setSearch = (value: string) => setSearchState({ urlSearch, value });
  const [status, setStatus] = useState(initial.status);
  const [customerId, setCustomerId] = useState(initial.customerId);
  const [responsible, setResponsible] = useState(initial.responsible);
  const [measurement, setMeasurement] = useState<"" | "finns" | "saknas">(initial.measurement);
  const [dateFrom, setDateFrom] = useState(initial.dateFrom);
  const [showClosed, setShowClosed] = useState(initial.showClosed);
  const [sortKey, setSortKey] = useState<SortKey | null>(() => readSortPreference().key);
  const [sortDirection, setSortDirection] = useState<SortDirection>(() => readSortPreference().direction);
  const [quickFilter, setQuickFilter] = useState<QuickFilter>(initial.quickFilter);

  useEffect(() => {
    writeFilterPrefs(typeof window === "undefined" ? null : window.sessionStorage, { quickFilter, status, customerId, responsible, measurement, dateFrom, showClosed, search });
  }, [quickFilter, status, customerId, responsible, measurement, dateFrom, showClosed, search]);

  useEffect(() => {
    if (!sortKey) return;
    try {
      window.localStorage.setItem(SORT_STORAGE_KEY, JSON.stringify({ key: sortKey, direction: sortDirection }));
    } catch {
      // Sorteringen fungerar fortfarande för den öppna vyn även utan lagring.
    }
  }, [sortKey, sortDirection]);

  const responsibleNames = useMemo(
    () => Array.from(new Set(projects.map((p) => p.responsible?.full_name).filter(Boolean))) as string[],
    [projects]
  );

  const quickCounts = useMemo(() => {
    const countableProjects = showClosed ? projects : projects.filter((project) => !isClosedProject(project));
    const counts: Record<QuickFilter, number> = {
      alla: countableProjects.length,
      nya: 0,
      kundbokningar: 0,
      forfragningar: 0,
      planera: 0,
      prioriterade: 0,
      "denna-vecka": 0,
      "nasta-vecka": 0,
      "nn-vecka": 0,
      "pa-vag": 0,
      levererade: 0,
      "saknar-uppgifter": 0,
      "kraver-foljebil": 0,
    };
    for (const p of countableProjects) {
      for (const f of QUICK_FILTERS) {
        if (f.key !== "alla" && matchesQuickFilter(p, f.key)) counts[f.key]++;
      }
    }
    return counts;
  }, [projects, showClosed]);

  const filtered = useMemo(() => {
    const matchingProjects = projects.filter((p) => {
      if (!showClosed && !status && !search.trim() && isClosedProject(p)) return false;
      if (!matchesQuickFilter(p, quickFilter)) return false;
      if (search) {
        const hay = [
          p.project_number,
          p.name,
          p.customer?.company_name,
          p.customer_reference,
          ...(p.locations ?? []).flatMap((l) => [l.name, l.address, l.company_name]),
          ...(p.cargo_items ?? []).map((item) => item.description),
        ]
          .filter(Boolean)
          .join(" ")
          .toLocaleLowerCase("sv");
        const terms = search.toLocaleLowerCase("sv").split(/\s+/).filter(Boolean);
        if (!terms.every((term) => hay.includes(term))) return false;
      }
      if (status && status !== ALL_STATUSES && p.status !== status) return false;
      if (customerId && p.customer_id !== customerId) return false;
      if (responsible && p.responsible?.full_name !== responsible) return false;
      if (measurement === "finns" && !p.measurement_link) return false;
      if (measurement === "saknas" && p.measurement_link) return false;
      if (dateFrom && (!p.planned_loading_date || p.planned_loading_date < dateFrom)) return false;
      return true;
    });

    return matchingProjects
      .map((project, originalIndex) => ({ project, originalIndex }))
      .sort((a, b) => {
        if (!sortKey) {
          const archiveDifference = Number(isArchivedOrInvoiced(a.project)) - Number(isArchivedOrInvoiced(b.project));
          return archiveDifference || a.originalIndex - b.originalIndex;
        }
        const valueDifference = compareSortValues(
          projectSortValue(a.project, sortKey),
          projectSortValue(b.project, sortKey),
          sortDirection
        );
        return valueDifference || a.originalIndex - b.originalIndex;
      })
      .map(({ project }) => project);
  }, [projects, search, status, customerId, responsible, measurement, dateFrom, quickFilter, showClosed, sortKey, sortDirection]);

  function handleSort(key: SortKey) {
    if (sortKey === key) {
      setSortDirection((current) => current === "asc" ? "desc" : "asc");
      return;
    }
    setSortKey(key);
    setSortDirection("asc");
  }

  function handleExport() {
    const header = [
      "Projektnummer", "Kund", "Gods", "Från", "Till", "Lastning", "Lossning",
      "Längd", "Bredd", "Höjd", "Vikt", "Status", "Prioriterad", "Ansvarig", "Ruttmätning", "Kräver följebil", "Fakturering", "Saknade uppgifter",
    ];
    const rows = filtered.map((p) => {
      const cargo = p.cargo_items?.[0];
      const loading = p.locations?.find((l) => l.type === "lastning");
      const unloading = p.locations?.find((l) => l.type === "lossning");
      return [
        p.project_number,
        p.customer?.company_name,
        cargo?.description,
        loading?.name,
        unloading?.name,
        formatDateAndTime(p.planned_loading_date, p.planned_loading_time),
        formatDateAndTime(p.planned_delivery_date, p.planned_delivery_time),
        cargo?.length_m,
        cargo?.width_m,
        cargo?.height_m,
        cargo?.weight_ton,
        p.status,
        effectiveProjectPriority(p),
        p.responsible?.full_name,
        p.measurement_link ? "Ja" : "Nej",
        projectHasOutstandingFollowVehicle(p) ? "Ja" : "Nej",
        p.invoice_status,
        getMissingFields(p).map((m) => m.label).join(", "),
      ];
    });
    downloadCsv(`jk-projekt-${new Date().toISOString().slice(0, 10)}.csv`, [header, ...rows]);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative w-full lg:w-auto">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Sök projekt, kund, lastnings-/lossningsort..."
            className="w-full rounded-lg border border-border bg-white py-2 pl-8 pr-3 text-sm outline-none focus:border-orange-400 focus:ring-2 focus:ring-orange-100 lg:w-72"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canCreate && (
            <Link to="/importera">
              <Button variant="secondary">
                <Upload size={16} /> Importera Excel
              </Button>
            </Link>
          )}
          <Button variant="secondary" onClick={handleExport}>
            <Download size={16} /> Exportera CSV
          </Button>
          {canCreate && (
            <Button onClick={() => setModalOpen(true)}>
              <Plus size={16} /> Nytt projekt
            </Button>
          )}
        </div>
      </div>

      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
        {QUICK_FILTERS.map((f) => (
          <button
            key={f.key}
            onClick={() => setQuickFilter(f.key)}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
              quickFilter === f.key
                ? "border-orange-500 bg-orange-500 text-white"
                : "border-border bg-white text-slate-600 hover:bg-slate-50"
            }`}
          >
            {f.label}
            <span className={`rounded-full px-1.5 text-[10px] ${quickFilter === f.key ? "bg-white/20" : "bg-slate-100 text-slate-500"}`}>
              {quickCounts[f.key]}
            </span>
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-3 rounded-xl border border-border bg-panel p-4 shadow-sm sm:grid-cols-2 xl:flex xl:flex-wrap">
        <select value={status} onChange={(e) => setStatus(e.target.value)} className="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm xl:w-auto">
          <option value="">Aktiva statusar</option>
          <option value={ALL_STATUSES}>Alla statusar (inkl. fakturerade)</option>
          {PROJECT_STATUSES.map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
        <select value={customerId} onChange={(e) => setCustomerId(e.target.value)} className="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm xl:w-auto">
          <option value="">Alla kunder</option>
          {customers.map((c) => (
            <option key={c.id} value={c.id}>{c.company_name}</option>
          ))}
        </select>
        <select value={responsible} onChange={(e) => setResponsible(e.target.value)} className="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm xl:w-auto">
          <option value="">Alla ansvariga</option>
          {responsibleNames.map((r) => (
            <option key={r} value={r}>{r}</option>
          ))}
        </select>
        <select value={measurement} onChange={(e) => setMeasurement(e.target.value as typeof measurement)} className="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm xl:w-auto">
          <option value="">Ruttmätning – alla</option>
          <option value="finns">Ruttmätning finns</option>
          <option value="saknas">Ruttmätning saknas</option>
        </select>
        <div className="flex min-w-0 items-center gap-2">
          <span className="shrink-0 text-sm text-slate-500">Lastning från</span>
          <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="min-w-0 flex-1 rounded-lg border border-border bg-white px-3 py-2 text-sm xl:flex-none" />
        </div>
        <label className="flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border border-border bg-white px-3 py-2 text-sm text-slate-700">
          <input type="checkbox" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} />
          Visa avslutade
        </label>
        {(status || customerId || responsible || measurement || dateFrom || search || showClosed) && (
          <button
            onClick={() => { setStatus(""); setCustomerId(""); setResponsible(""); setMeasurement(""); setDateFrom(""); setSearch(""); setShowClosed(false); }}
            className="text-sm text-orange-600 hover:text-orange-700"
          >
            Rensa filter
          </button>
        )}
      </div>

      <div className="space-y-3 md:hidden">
        {filtered.map((p) => {
          const cargo = p.cargo_items?.[0];
          const loading = p.locations?.find((l) => l.type === "lastning");
          const unloading = p.locations?.find((l) => l.type === "lossning");
          const missing = getMissingFields(p);
          const priority = effectiveProjectPriority(p);
          return (
            <article
              key={p.id}
              onClick={() => navigate(`/projekt/${p.id}`)}
              className={`cursor-pointer rounded-xl border border-border bg-panel p-4 shadow-sm ${missing.length > 0 ? "border-amber-200 bg-amber-50/50" : ""}`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-slate-800">{p.project_number}</div>
                  <div className="mt-0.5 line-clamp-2 text-sm text-slate-600">{p.name}</div>
                  <div className="mt-1 text-xs text-slate-500">{p.customer?.company_name ?? "Kund saknas"}</div>
                </div>
                {projectHasOutstandingFollowVehicle(p) && (
                  <TriangleAlert size={17} className="shrink-0 text-amber-600" aria-label="Kräver följebil eller VTL" />
                )}
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <label className="min-w-0 text-xs text-slate-400">
                  Status
                  <select
                    value={p.status}
                    disabled={!canEdit}
                    onClick={(event) => event.stopPropagation()}
                    onChange={(event) => updateProjectStatus(p.id, event.target.value as ProjectStatus)}
                    className={`mt-1 w-full rounded-md border-0 px-2 py-1.5 text-xs font-semibold outline-none ring-1 ring-inset ring-black/5 focus:ring-2 focus:ring-orange-400 disabled:opacity-100 ${STATUS_STYLES[p.status]}`}
                  >
                    {PROJECT_STATUSES.map((item) => <option key={item} value={item}>{item}</option>)}
                  </select>
                </label>
                <label className="min-w-0 text-xs text-slate-400">
                  Prioriterad
                  {priority ? (
                    <select
                      value={priority}
                      disabled={!canEdit}
                      onClick={(event) => event.stopPropagation()}
                      onChange={(event) => updateProjectPriority(p.id, event.target.value as ProjectPriority)}
                      className={`mt-1 w-full rounded-md border-0 px-2 py-1.5 text-xs font-semibold outline-none ring-1 ring-inset ring-black/5 focus:ring-2 focus:ring-orange-400 disabled:opacity-100 ${PRIORITY_STYLES[priority]}`}
                    >
                      {PROJECT_PRIORITIES.map((item) => <option key={item} value={item}>{item}</option>)}
                    </select>
                  ) : (
                    <span className="mt-1 block px-2 py-1.5 text-xs text-slate-400">–</span>
                  )}
                </label>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-3 text-xs text-slate-600">
                <div className="min-w-0">
                  <div className="text-slate-400">Från</div>
                  <div className="truncate">{loading?.name ?? "–"}</div>
                </div>
                <div className="min-w-0">
                  <div className="text-slate-400">Till</div>
                  <div className="truncate">{unloading?.name ?? "–"}</div>
                </div>
                <div>
                  <div className="text-slate-400">Lastning</div>
                  <div>{formatDateAndTime(p.planned_loading_date, p.planned_loading_time)}</div>
                </div>
                <div>
                  <div className="text-slate-400">Ansvarig</div>
                  <div>{p.responsible?.full_name ?? "–"}</div>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                {cargo?.length_m && <span>L {cargo.length_m} m</span>}
                {cargo?.width_m && <span>B {cargo.width_m} m</span>}
                {cargo?.height_m && <span>H {cargo.height_m} m</span>}
                {cargo?.weight_ton && <span>{cargo.weight_ton} t</span>}
                {(p.cargo_items?.length ?? 0) > 1 && <span>{p.cargo_items?.length} godsrader</span>}
                <span>{p.invoice_status}</span>
              </div>
              {missing.length > 0 && <div className="mt-3"><MissingFieldsBadge missing={missing} /></div>}
            </article>
          );
        })}
        {filtered.length === 0 && (
          <div className="rounded-xl border border-border bg-panel px-4 py-10 text-center text-sm text-slate-500">
            Inga projekt matchar filtren.
          </div>
        )}
      </div>

      <div className="hidden overflow-x-auto rounded-xl border border-border bg-panel shadow-sm md:block">
        <table className="w-full min-w-[1680px] text-left text-sm">
          <thead>
            <tr className="border-b border-border bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <SortableHeader label="Projekt" sortKey="project" activeKey={sortKey} direction={sortDirection} onSort={handleSort} />
              <SortableHeader label="Kund" sortKey="customer" activeKey={sortKey} direction={sortDirection} onSort={handleSort} />
              <SortableHeader label="Projekt/gods" sortKey="cargo" activeKey={sortKey} direction={sortDirection} onSort={handleSort} />
              <SortableHeader label="Från" sortKey="loadingPlace" activeKey={sortKey} direction={sortDirection} onSort={handleSort} />
              <SortableHeader label="Till" sortKey="unloadingPlace" activeKey={sortKey} direction={sortDirection} onSort={handleSort} />
              <SortableHeader label="Lastning" sortKey="loadingDate" activeKey={sortKey} direction={sortDirection} onSort={handleSort} />
              <SortableHeader label="Leverans" sortKey="deliveryDate" activeKey={sortKey} direction={sortDirection} onSort={handleSort} />
              <SortableHeader label="Längd" sortKey="length" activeKey={sortKey} direction={sortDirection} onSort={handleSort} />
              <SortableHeader label="Bredd" sortKey="width" activeKey={sortKey} direction={sortDirection} onSort={handleSort} />
              <SortableHeader label="Höjd" sortKey="height" activeKey={sortKey} direction={sortDirection} onSort={handleSort} />
              <SortableHeader label="Vikt" sortKey="weight" activeKey={sortKey} direction={sortDirection} onSort={handleSort} />
              <SortableHeader label="Status" sortKey="status" activeKey={sortKey} direction={sortDirection} onSort={handleSort} />
              <SortableHeader label="Prioriterad" sortKey="priority" activeKey={sortKey} direction={sortDirection} onSort={handleSort} />
              <SortableHeader label="Ansvarig" sortKey="responsible" activeKey={sortKey} direction={sortDirection} onSort={handleSort} />
              <SortableHeader label="Rutt" sortKey="route" activeKey={sortKey} direction={sortDirection} onSort={handleSort} centered />
              <SortableHeader label="Följebil" sortKey="followVehicle" activeKey={sortKey} direction={sortDirection} onSort={handleSort} centered />
              <SortableHeader label="Fakturering" sortKey="invoice" activeKey={sortKey} direction={sortDirection} onSort={handleSort} />
              <SortableHeader label="Saknade uppgifter" sortKey="missing" activeKey={sortKey} direction={sortDirection} onSort={handleSort} />
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {filtered.map((p) => {
              const cargo = p.cargo_items?.[0];
              const loading = p.locations?.find((l) => l.type === "lastning");
              const unloading = p.locations?.find((l) => l.type === "lossning");
              const missing = getMissingFields(p);
              const priority = effectiveProjectPriority(p);
              return (
                <tr
                  key={p.id}
                  onClick={() => navigate(`/projekt/${p.id}`)}
                  className={`cursor-pointer ${missing.length > 0 ? "bg-amber-50/40 hover:bg-amber-100" : "hover:bg-slate-50"}`}
                >
                  <td className="px-4 py-3">
                    <Link
                      to={`/projekt/${p.id}`}
                      onClick={(e) => e.stopPropagation()}
                      className="font-medium text-slate-800 hover:text-orange-600"
                    >
                      {p.project_number}
                    </Link>
                    <div className="text-xs text-slate-500">{p.name}</div>
                  </td>
                  <td className="px-4 py-3 text-slate-600">{p.customer?.company_name}</td>
                  <td className="px-4 py-3 text-slate-600">
                    {cargo?.description ?? "–"}
                    {(p.cargo_items?.length ?? 0) > 1 && (
                      <div className="text-xs text-slate-400">+ {(p.cargo_items?.length ?? 1) - 1} godsrad(er)</div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-slate-600"><span className="flex items-center gap-1 text-xs"><MapPin size={11} />{loading?.name ?? "–"}</span></td>
                  <td className="px-4 py-3 text-slate-600"><span className="flex items-center gap-1 text-xs"><MapPin size={11} />{unloading?.name ?? "–"}</span></td>
                  <td className="px-4 py-3 text-slate-600">{formatDateAndTime(p.planned_loading_date, p.planned_loading_time)}</td>
                  <td className="px-4 py-3 text-slate-600">{formatDateAndTime(p.planned_delivery_date, p.planned_delivery_time)}</td>
                  <td className="px-4 py-3 text-slate-600">{cargo?.length_m ? `${cargo.length_m} m` : "–"}</td>
                  <td className="px-4 py-3 text-slate-600">{cargo?.width_m ? `${cargo.width_m} m` : "–"}</td>
                  <td className="px-4 py-3 text-slate-600">{cargo?.height_m ? `${cargo.height_m} m` : "–"}</td>
                  <td className="px-4 py-3 text-slate-600">{cargo?.weight_ton ? `${cargo.weight_ton} t` : "–"}</td>
                  <td className="px-4 py-3">
                    {canEdit ? (
                      <select
                        aria-label={`Status för ${p.project_number}`}
                        value={p.status}
                        onClick={(event) => event.stopPropagation()}
                        onChange={(event) => updateProjectStatus(p.id, event.target.value as ProjectStatus)}
                        className={`w-32 rounded-md border-0 px-2 py-1 text-xs font-semibold outline-none ring-1 ring-inset ring-black/5 focus:ring-2 focus:ring-orange-400 ${STATUS_STYLES[p.status]}`}
                      >
                        {PROJECT_STATUSES.map((item) => <option key={item} value={item}>{item}</option>)}
                      </select>
                    ) : (
                      <span className={`status-pill ${STATUS_STYLES[p.status]}`}>{p.status}</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {priority === null ? (
                      <span className="text-slate-300">–</span>
                    ) : canEdit ? (
                      <select
                        aria-label={`Prioritering för ${p.project_number}`}
                        value={priority}
                        onClick={(event) => event.stopPropagation()}
                        onChange={(event) => updateProjectPriority(p.id, event.target.value as ProjectPriority)}
                        className={`w-28 rounded-md border-0 px-2 py-1 text-xs font-semibold outline-none ring-1 ring-inset ring-black/5 focus:ring-2 focus:ring-orange-400 ${PRIORITY_STYLES[priority]}`}
                      >
                        {PROJECT_PRIORITIES.map((item) => <option key={item} value={item}>{item}</option>)}
                      </select>
                    ) : (
                      <span className={`status-pill ${PRIORITY_STYLES[priority]}`}>{priority}</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-slate-600">{p.responsible?.full_name ?? "–"}</td>
                  <td className="px-4 py-3 text-center">
                    {p.measurement_link ? <Ruler size={16} className="inline text-emerald-600" /> : <span className="text-slate-300">–</span>}
                  </td>
                  <td className="px-4 py-3 text-center" title={projectHasOutstandingFollowVehicle(p) ? "Kräver bokad följebil eller VTL" : hasCompletedFollowVehicleOrder(p) ? "Följebil eller VTL är bokad och klar" : undefined}>
                    {projectHasOutstandingFollowVehicle(p)
                      ? <TriangleAlert size={16} className="inline text-amber-600" />
                      : hasCompletedFollowVehicleOrder(p)
                        ? <CheckCircle2 size={16} className="inline text-emerald-600" />
                        : <span className="text-slate-300">–</span>}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">{p.invoice_status}</td>
                  <td className="px-4 py-3"><MissingFieldsBadge missing={missing} /></td>
                </tr>
              );
            })}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={18} className="px-4 py-10 text-center text-sm text-slate-500">
                  Inga projekt matchar filtren.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <ProjectFormModal open={modalOpen} onClose={() => setModalOpen(false)} />
    </div>
  );
}
