import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { ActivityCategory, AssignmentSession } from "../types";
import { useAuth } from "../lib/auth";
import { useAttendance } from "./attendance";
import { useWorkReports } from "./workReports";
import { isSupabaseConfigured } from "../lib/supabase";
import { canViewPayroll } from "../lib/attendanceEngine";
import { sameTarget, targetOfSession, type ActivityTarget, type DayRowPayload } from "../lib/activities";
import type { WorkReportInput } from "../lib/workReportEngine";
import * as repo from "./sessionRepository";

// Aktivitetspass: tid på uppdrag eller kategorier under arbetsdagen. Bara ett pass pågår åt gången.
// Mockläget (utan databas) klarar att byta aktivitet; att registrera hela dagar kräver databasen.
const MOCK_KEY = "jk-mock-assignment-sessions";
const MOCK_CATEGORIES: ActivityCategory[] = ["Kontor", "Lager", "Utbildning", "Övrigt arbete"].map((label, index) => ({ id: `mock-cat-${index}`, org_id: "mock", label, active: true, sort_order: index }));
const HISTORY_DAYS = 100;

function readSessions(): AssignmentSession[] {
  try {
    const raw = window.localStorage.getItem(MOCK_KEY);
    return raw ? (JSON.parse(raw) as AssignmentSession[]) : [];
  } catch {
    return [];
  }
}

interface SessionsShape {
  isLoading: boolean;
  error: string | null;
  categories: ActivityCategory[];
  // Mitt pågående pass.
  current: AssignmentSession | null;
  // Alla pass de senaste dagarna (egna, och för behöriga hela personalens), nyast först.
  sessions: AssignmentSession[];
  // Pågående pass för all personal (behöriga), plus mitt eget.
  open: AssignmentSession[];
  // Byt aktivitet. Är man inte instämplad stämplas man in först.
  switchActivity: (target: ActivityTarget) => Promise<void>;
  report: (id: string, input: WorkReportInput) => Promise<void>;
  registerDay: (date: string, rows: DayRowPayload[], reason: string) => Promise<void>;
  addCategory: (label: string) => Promise<void>;
  updateCategory: (id: string, patch: Partial<Pick<ActivityCategory, "label" | "active" | "sort_order">>) => Promise<void>;
  deleteCategory: (id: string) => Promise<void>;
  refresh: () => Promise<void>;
}

const Ctx = createContext<SessionsShape | null>(null);

export function SessionsProvider({ children }: { children: ReactNode }) {
  const { currentProfile } = useAuth();
  const attendance = useAttendance();
  const workReports = useWorkReports();
  const active = currentProfile?.status === "aktiv";
  const actor = useMemo(() => (currentProfile && active ? { id: currentProfile.id, orgId: currentProfile.org_id } : null), [currentProfile, active]);

  const [sessions, setSessions] = useState<AssignmentSession[]>(() => (isSupabaseConfigured ? [] : readSessions()));
  const [categories, setCategories] = useState<ActivityCategory[]>(() => (isSupabaseConfigured ? [] : MOCK_CATEGORIES));
  const ref = useRef(sessions);
  const commit = useCallback((next: AssignmentSession[]) => {
    ref.current = next;
    setSessions(next);
  }, []);
  const [isLoading, setIsLoading] = useState(isSupabaseConfigured);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    if (!isSupabaseConfigured || !active) return;
    const since = new Date(Date.now() - HISTORY_DAYS * 86400000).toISOString();
    const [rows, cats] = await Promise.all([repo.loadSessions(since), repo.loadCategories()]);
    commit(rows);
    setCategories(cats);
  }, [active, commit]);

  useEffect(() => {
    if (!isSupabaseConfigured || !active) return;
    let live = true;
    setIsLoading(true);
    reload()
      .then(() => live && setError(null))
      .catch((e) => live && setError(e instanceof Error ? e.message : "Kunde inte läsa aktiviteter."))
      .finally(() => live && setIsLoading(false));
    return () => {
      live = false;
    };
  }, [active, reload]);

  useEffect(() => {
    if (isSupabaseConfigured) return;
    try {
      window.localStorage.setItem(MOCK_KEY, JSON.stringify(sessions));
    } catch {
      // Mockläget fungerar ändå under den öppna sessionen.
    }
  }, [sessions]);

  const requireActor = useCallback(() => {
    if (!actor) throw new Error("Kontot är inte aktivt.");
    return actor;
  }, [actor]);

  const current = useMemo(() => sessions.find((s) => !s.ended_at && s.user_id === actor?.id) ?? null, [sessions, actor]);
  const canSeeOthers = Boolean(currentProfile && canViewPayroll(currentProfile.role));
  const open = useMemo(() => sessions.filter((s) => !s.ended_at && (s.user_id === actor?.id || (canSeeOthers && s.org_id === actor?.orgId))), [sessions, actor, canSeeOthers]);

  const switchActivity: SessionsShape["switchActivity"] = useCallback(
    async (target) => {
      const who = requireActor();
      if (target.kind === "none") throw new Error("Välj ett uppdrag eller en kategori.");
      if (current && sameTarget(targetOfSession(current), target)) return;
      // En enda klocka: väljer man aktivitet utan att vara instämplad stämplas man också in.
      if (!attendance.openEntry) await attendance.clock("clockin");
      const args = {
        id: crypto.randomUUID(),
        projectId: target.kind === "project" ? target.projectId : null,
        taskId: target.kind === "project" ? target.taskId : null,
        categoryId: target.kind === "category" ? target.categoryId : null,
      };
      if (isSupabaseConfigured) {
        await repo.rpcActivitySwitch(args);
        await reload();
        return;
      }
      const nowIso = new Date().toISOString();
      commit([
        { id: args.id, org_id: who.orgId, user_id: who.id, project_id: args.projectId, category_id: args.categoryId, task_id: args.taskId, started_at: nowIso, ended_at: null, waiting_started_at: null, waiting_minutes: 0, report_id: null, created_at: nowIso },
        ...ref.current.map((s) => (!s.ended_at && s.user_id === who.id ? { ...s, ended_at: nowIso } : s)),
      ]);
    },
    [attendance, commit, current, reload, requireActor]
  );

  const report: SessionsShape["report"] = useCallback(
    async (id, input) => {
      requireActor();
      if (isSupabaseConfigured) {
        await repo.rpcActivityReport(id, input);
        await Promise.all([reload(), workReports.refresh()]);
        return;
      }
      await workReports.saveReport(input);
      commit(ref.current.map((s) => (s.id === id ? { ...s, report_id: input.id } : s)));
    },
    [commit, reload, requireActor, workReports]
  );

  const registerDay: SessionsShape["registerDay"] = useCallback(
    async (date, rows, reason) => {
      requireActor();
      if (!isSupabaseConfigured) throw new Error("Att registrera en hel dag kräver databasen.");
      await repo.rpcDayRegister(date, rows, reason);
      await Promise.all([reload(), attendance.refresh()]);
    },
    [attendance, reload, requireActor]
  );

  const addCategory: SessionsShape["addCategory"] = useCallback(
    async (label) => {
      const who = requireActor();
      if (!isSupabaseConfigured) {
        setCategories((list) => [...list, { id: crypto.randomUUID(), org_id: who.orgId, label: label.trim(), active: true, sort_order: list.length + 1 }]);
        return;
      }
      await repo.insertCategory(who.orgId, label, categories.reduce((max, c) => Math.max(max, c.sort_order), 0) + 1);
      await reload();
    },
    [categories, reload, requireActor]
  );

  const updateCategory: SessionsShape["updateCategory"] = useCallback(
    async (id, patch) => {
      if (!isSupabaseConfigured) {
        setCategories((list) => list.map((c) => (c.id === id ? { ...c, ...patch } : c)));
        return;
      }
      await repo.updateCategory(id, patch);
      await reload();
    },
    [reload]
  );

  const deleteCategory: SessionsShape["deleteCategory"] = useCallback(
    async (id) => {
      if (!isSupabaseConfigured) {
        setCategories((list) => list.filter((c) => c.id !== id));
        return;
      }
      await repo.deleteCategory(id);
      await reload();
    },
    [reload]
  );

  const value: SessionsShape = { isLoading, error, categories, current, sessions, open, switchActivity, report, registerDay, addCategory, updateCategory, deleteCategory, refresh: reload };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSessions() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useSessions måste användas inom SessionsProvider");
  return ctx;
}
