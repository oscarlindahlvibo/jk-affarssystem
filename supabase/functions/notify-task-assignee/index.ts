import { addInboxNotifications } from "../_shared/inbox.ts";
import { sendUserPush } from "../_shared/webPush.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const APP_URL = "https://projekt.jkprojekt.se";
const ALLOWED_ORIGINS = new Set([APP_URL, "http://127.0.0.1:5173", "http://localhost:5173"]);
const MANAGER_ROLES = new Set(["admin", "projektledare"]);

function cors(origin: string | null) {
  return {
    "Access-Control-Allow-Origin": origin && ALLOWED_ORIGINS.has(origin) ? origin : APP_URL,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    Vary: "Origin",
  };
}
function json(body: unknown, status: number, origin: string | null) {
  return Response.json(body, { status, headers: { ...cors(origin), "Content-Type": "application/json" } });
}
async function api(path: string, init: RequestInit = {}) {
  return fetch(`${SUPABASE_URL}${path}`, {
    ...init,
    headers: { apikey: SERVICE_ROLE_KEY, Authorization: `Bearer ${SERVICE_ROLE_KEY}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
  });
}
async function rows(path: string) {
  const response = await api(path);
  if (!response.ok) throw new Error(`Database query failed (${response.status})`);
  return await response.json() as Record<string, unknown>[];
}

Deno.serve(async (request) => {
  const origin = request.headers.get("origin");
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin) });
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405, origin);
  if (origin && !ALLOWED_ORIGINS.has(origin)) return json({ error: "Origin not allowed" }, 403, origin);
  const authorization = request.headers.get("authorization");
  if (!authorization?.startsWith("Bearer ")) return json({ error: "Authentication required" }, 401, origin);
  const userResponse = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: ANON_KEY, Authorization: authorization } });
  if (!userResponse.ok) return json({ error: "Invalid session" }, 401, origin);
  const user = await userResponse.json();
  const senders = await rows(`/rest/v1/profiles?id=eq.${encodeURIComponent(user.id)}&status=eq.aktiv&select=id,org_id,role`);
  const sender = senders[0];
  if (!sender || !MANAGER_ROLES.has(String(sender.role))) return json({ error: "Du saknar behörighet." }, 403, origin);
  const body = await request.json().catch(() => ({}));
  const taskId = typeof body.task_id === "string" ? body.task_id : "";
  if (!/^[0-9a-f-]{36}$/i.test(taskId)) return json({ error: "Ogiltig arbetsorder." }, 400, origin);

  try {
    const tasks = await rows(`/rest/v1/tasks?id=eq.${encodeURIComponent(taskId)}&select=*`);
    const task = tasks[0];
    if (!task?.assignee_id) return json({ ok: true, skipped: true }, 200, origin);
    const projects = await rows(`/rest/v1/projects?id=eq.${encodeURIComponent(String(task.project_id))}&org_id=eq.${encodeURIComponent(String(sender.org_id))}&select=id,org_id,project_number,name,status,invoice_status`);
    const project = projects[0];
    if (!project) return json({ error: "Projektet hittades inte." }, 404, origin);
    if (task.status === "Klar" || ["Levererad", "Avbokad", "Fakturerad"].includes(String(project.status)) || project.invoice_status === "Fakturerad") return json({ ok: true, skipped: true }, 200, origin);
    const assignees = await rows(`/rest/v1/profiles?id=eq.${encodeURIComponent(String(task.assignee_id))}&org_id=eq.${encodeURIComponent(String(sender.org_id))}&status=eq.aktiv&select=id,full_name,notify_push`);
    const assignee = assignees[0];
    if (!assignee) return json({ error: "Den ansvariga är inte aktiv i bolaget." }, 422, origin);

    await addInboxNotifications([{
      org_id: String(project.org_id), user_id: String(assignee.id), kind: "task", title: `Ny arbetsorder · ${project.project_number}`,
      body: String(task.task).slice(0, 200), url: `/projekt/${project.id}`, project_id: String(project.id),
    }]);

    // A push failure must not prevent the existing email notification.
    let pushResult = { sent: 0, failed: 0, configured: false };
    try {
      if (assignee.notify_push !== false) pushResult = await sendUserPush(String(assignee.id), String(project.org_id), {
        title: `Ny arbetsorder · ${project.project_number}`,
        body: String(task.task).slice(0, 200), url: `/projekt/${project.id}`, tag: `jk-task-${task.id}`,
      });
    } catch { console.error("Task push delivery failed"); }
    // E-postnotiser är avstängda i systemet: arbetsordern når mottagaren via push och notislistan (klockan).
    return json({ ok: true, push: pushResult }, 200, origin);
  } catch (error) {
    console.error("Task notification failed", error);
    return json({ error: "E-postnotisen kunde inte skapas." }, 500, origin);
  }
});
