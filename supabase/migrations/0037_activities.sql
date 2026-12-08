-- Aktiviteter på stämpelklockan: man stämplar in och väljer vad man arbetar med (ett uppdrag/projekt eller en kategori som
-- Kontor, Lager, Utbildning), kan byta aktivitet under dagen, eller registrera/fördela dagen i efterhand.
--
-- Aktiviteter ligger i assignment_sessions (nu "aktivitetspass"): exakt ett mål per pass, antingen project_id eller
-- category_id. De påverkar aldrig lönegrundande närvaro (attendance_*) utom när en dag registreras/fördelas via day_register
-- (som då ändrar närvaron med orsak och logg, precis som övriga manuella ändringar). Bara ett pass pågår åt gången.

-- ============================================================
-- Kategorier (admin hanterar i Inställningar)
-- ============================================================
create table if not exists activity_categories (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  label text not null check (length(btrim(label)) between 1 and 60),
  active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, label)
);

alter table activity_categories enable row level security;
drop policy if exists "org members read activity categories" on activity_categories;
drop policy if exists "admins manage activity categories" on activity_categories;
create policy "org members read activity categories" on activity_categories for select
  using (org_id = current_org_id());
create policy "admins manage activity categories" on activity_categories for all
  using (is_active_admin() and org_id = current_org_id())
  with check (is_active_admin() and org_id = current_org_id());
grant select, insert, update, delete on activity_categories to authenticated;

insert into activity_categories (org_id, label, sort_order)
select o.id, v.label, v.sort_order
from organizations o
cross join (values ('Kontor', 1), ('Lager', 2), ('Utbildning', 3), ('Övrigt arbete', 4)) as v(label, sort_order)
on conflict (org_id, label) do nothing;

-- ============================================================
-- Aktivitetspass = assignment_sessions med antingen projekt eller kategori
-- ============================================================
alter table assignment_sessions alter column project_id drop not null;
alter table assignment_sessions add column if not exists category_id uuid references activity_categories (id);
alter table assignment_sessions drop constraint if exists assignment_sessions_one_target;
alter table assignment_sessions add constraint assignment_sessions_one_target
  check ((project_id is not null)::int + (category_id is not null)::int = 1);
create index if not exists idx_assignment_sessions_user_start on assignment_sessions (user_id, started_at desc);

-- Gemensam kontroll av mål (projekt/arbetsorder/kategori) för en aktivitet.
create or replace function activity_validate_target(p_org uuid, p_project uuid, p_task uuid, p_category uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  project_row projects;
begin
  if (p_project is not null)::int + (p_category is not null)::int <> 1 then raise exception 'Välj antingen ett uppdrag eller en kategori.'; end if;
  if p_project is not null then
    select * into project_row from projects where id = p_project and org_id = p_org;
    if project_row.id is null then raise exception 'Projektet hittades inte.' using errcode = '42501'; end if;
    if project_row.status in ('Avbokad', 'Fakturerad') then raise exception 'Projektet är % och kan inte få nya uppdrag.', lower(project_row.status); end if;
    if p_task is not null and not exists (select 1 from tasks where id = p_task and project_id = project_row.id) then
      raise exception 'Arbetsordern tillhör inte projektet.';
    end if;
  else
    if p_task is not null then raise exception 'Arbetsorder kan bara anges för uppdrag.'; end if;
    if not exists (select 1 from activity_categories where id = p_category and org_id = p_org and active) then
      raise exception 'Kategorin hittades inte eller är inaktiv.';
    end if;
  end if;
end;
$$;
revoke all on function activity_validate_target(uuid, uuid, uuid, uuid) from public, anon, authenticated;

-- ============================================================
-- Byt aktivitet (även första gången efter instämpling). Det pågående passet stängs och ett nytt startar.
-- ============================================================
create or replace function activity_switch(
  p_id uuid, p_project_id uuid default null, p_task_id uuid default null, p_category_id uuid default null, p_at timestamptz default null
)
returns assignment_sessions
language plpgsql
security definer
set search_path = public
as $$
declare
  actor profiles;
  existing assignment_sessions;
  open_row assignment_sessions;
  saved assignment_sessions;
  v_at timestamptz := coalesce(p_at, now());
begin
  select * into actor from profiles where id = auth.uid() and status = 'aktiv';
  if actor.id is null then raise exception 'Åtgärden nekas.' using errcode = '42501'; end if;
  if p_id is null then raise exception 'Ogiltig aktivitet.'; end if;
  perform pg_advisory_xact_lock(hashtextextended('assignment-session:' || actor.id::text, 0));

  select * into existing from assignment_sessions where id = p_id;
  if existing.id is not null then
    if existing.user_id <> actor.id then raise exception 'Åtgärden nekas.' using errcode = '42501'; end if;
    return existing; -- idempotent omförsök
  end if;

  if not exists (select 1 from attendance_entries where user_id = actor.id and end_time is null) then
    raise exception 'Stämpla in först.';
  end if;
  if v_at > now() + interval '5 minutes' or v_at < now() - interval '15 minutes' then raise exception 'Ogiltig starttid.'; end if;
  perform activity_validate_target(actor.org_id, p_project_id, p_task_id, p_category_id);

  for open_row in select * from assignment_sessions where user_id = actor.id and ended_at is null order by started_at desc for update loop
    if open_row.project_id is not distinct from p_project_id and open_row.category_id is not distinct from p_category_id
       and open_row.task_id is not distinct from p_task_id then
      return open_row; -- redan på den aktiviteten
    end if;
    update assignment_sessions
    set ended_at = greatest(v_at, started_at),
        waiting_minutes = waiting_minutes + case when waiting_started_at is null then 0
          else greatest(floor(extract(epoch from (greatest(v_at, started_at) - waiting_started_at)) / 60)::int, 0) end,
        waiting_started_at = null
    where id = open_row.id;
  end loop;

  insert into assignment_sessions (id, org_id, user_id, project_id, task_id, category_id, started_at)
  values (p_id, actor.org_id, actor.id, p_project_id, p_task_id, p_category_id, v_at)
  returning * into saved;
  return saved;
end;
$$;
revoke all on function activity_switch(uuid, uuid, uuid, uuid, timestamptz) from public, anon;
grant execute on function activity_switch(uuid, uuid, uuid, uuid, timestamptz) to authenticated;

-- ============================================================
-- Rapport från ett aktivitetspass (uppdrag). Samma sparande som session_finish men passet stängs inte.
-- ============================================================
create or replace function activity_report(p_id uuid, p_report jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  actor profiles;
  target assignment_sessions;
  saved work_reports;
begin
  select * into actor from profiles where id = auth.uid() and status = 'aktiv';
  if actor.id is null then raise exception 'Åtgärden nekas.' using errcode = '42501'; end if;
  select * into target from assignment_sessions where id = p_id and user_id = actor.id for update;
  if target.id is null then raise exception 'Aktiviteten hittades inte.'; end if;
  if target.project_id is null then raise exception 'Bara uppdrag på projekt kan rapporteras.'; end if;
  if target.report_id is not null then return jsonb_build_object('session_id', target.id, 'report_id', target.report_id); end if;
  if p_report is null or jsonb_typeof(p_report) <> 'object' then raise exception 'Ogiltig rapport.'; end if;

  select * into saved from work_report_save(
    p_report || jsonb_build_object('project_id', target.project_id, 'performer_type', 'employee', 'performer_profile_id', actor.id)
      || case when target.task_id is not null and not (p_report ? 'task_id') then jsonb_build_object('task_id', target.task_id) else '{}'::jsonb end
  );
  update assignment_sessions set report_id = saved.id where id = target.id;
  return jsonb_build_object('session_id', target.id, 'report_id', saved.id);
end;
$$;
revoke all on function activity_report(uuid, jsonb) from public, anon;
grant execute on function activity_report(uuid, jsonb) to authenticated;

-- ============================================================
-- Registrera/fördela en hel dag. Raderna ersätter dagens närvaro och aktiviteter:
--   work   = arbetstid (med projekt eller kategori, eller utan = ospecificerat arbete)
--   break / lunch = rast
-- Närvaron ändras bara om arbets-/rasttiderna faktiskt ändras (då krävs orsak, och ändringen loggas och
-- låsta/attesterade perioder skyddas som vanligt). Att bara byta aktivitet på redan stämplad tid rör inte närvaron.
-- ============================================================
create or replace function day_register(p_date date, p_rows jsonb, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  actor profiles;
  day_start timestamptz;
  day_end timestamptz;
  item jsonb;
  prev_end timestamptz;
  v_kind text;
  v_start timestamptz;
  v_end timestamptz;
  v_id uuid;
  merged jsonb := '[]'::jsonb;
  last_entry jsonb;
  existing_json jsonb;
  existing_entry attendance_entries;
  keep_ids uuid[] := '{}';
  segments integer := 0;
  entries_changed boolean := false;
  sess assignment_sessions;
  row_project uuid;
  row_task uuid;
  row_category uuid;
begin
  select * into actor from profiles where id = auth.uid() and status = 'aktiv';
  if actor.id is null then raise exception 'Åtgärden nekas.' using errcode = '42501'; end if;
  if p_date is null or p_date < date '2020-01-01' then raise exception 'Ogiltigt datum.'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 or jsonb_array_length(p_rows) > 30 then
    raise exception 'Ogiltiga rader.';
  end if;
  day_start := p_date::timestamp at time zone 'Europe/Stockholm';
  day_end := (p_date + 1)::timestamp at time zone 'Europe/Stockholm';

  perform pg_advisory_xact_lock(hashtextextended('attendance-clock:' || actor.id::text, 0));
  perform pg_advisory_xact_lock(hashtextextended('assignment-session:' || actor.id::text, 0));

  if exists (select 1 from attendance_entries where user_id = actor.id and end_time is null and start_time < day_end) then
    raise exception 'Du är instämplad. Stämpla ut innan du ändrar dagen.';
  end if;

  -- Validera och bygg önskad närvaro (angränsande arbetsrader slås ihop till ett pass).
  prev_end := null;
  for item in select e.value from jsonb_array_elements((select jsonb_agg(v.value order by (v.value ->> 'start')::timestamptz) from jsonb_array_elements(p_rows) v)) e loop
    v_kind := coalesce(nullif(item ->> 'kind', ''), 'work');
    v_start := (item ->> 'start')::timestamptz;
    v_end := (item ->> 'end')::timestamptz;
    if v_kind not in ('work', 'break', 'lunch') then raise exception 'Ogiltig typ.'; end if;
    if v_start is null or v_end is null or v_end <= v_start then raise exception 'Sluttiden måste vara efter starttiden.'; end if;
    if v_start < day_start or v_end > day_end then raise exception 'Raderna måste ligga inom %.', p_date; end if;
    if v_end > now() + interval '5 minutes' then raise exception 'Tiden kan inte ligga i framtiden.'; end if;
    if prev_end is not null and v_start < prev_end then raise exception 'Raderna överlappar varandra.' using errcode = '23P01'; end if;
    if v_kind <> 'work' and ((item ->> 'project_id') is not null or (item ->> 'category_id') is not null) then
      raise exception 'En rast kan inte ha ett uppdrag eller en kategori.';
    end if;
    if v_kind = 'work' and ((item ->> 'project_id') is not null or (item ->> 'category_id') is not null) then
      perform activity_validate_target(actor.org_id, nullif(item ->> 'project_id', '')::uuid, nullif(item ->> 'task_id', '')::uuid, nullif(item ->> 'category_id', '')::uuid);
    end if;
    last_entry := case when jsonb_array_length(merged) = 0 then null else merged -> (jsonb_array_length(merged) - 1) end;
    if v_kind = 'work' and last_entry is not null and last_entry ->> 'type' = 'work' and (last_entry ->> 'end')::timestamptz = v_start then
      merged := jsonb_set(merged, array[(jsonb_array_length(merged) - 1)::text, 'end'], to_jsonb(v_end));
    else
      merged := merged || jsonb_build_array(jsonb_build_object('type', v_kind, 'start', v_start, 'end', v_end));
    end if;
    prev_end := v_end;
  end loop;

  -- Finns det någon skillnad mot dagens närvaro?
  select coalesce(jsonb_agg(jsonb_build_object('type', e.entry_type, 'start', e.start_time, 'end', e.end_time) order by e.start_time), '[]'::jsonb)
  into existing_json
  from attendance_entries e where e.user_id = actor.id and e.end_time is not null and sthlm_date(e.start_time) = p_date;
  entries_changed := not (
    jsonb_array_length(existing_json) = jsonb_array_length(merged)
    and not exists (
      select 1 from jsonb_array_elements(existing_json) with ordinality a(v, i)
      join jsonb_array_elements(merged) with ordinality b(v, i) using (i)
      where a.v ->> 'type' <> b.v ->> 'type'
         or (a.v ->> 'start')::timestamptz <> (b.v ->> 'start')::timestamptz
         or (a.v ->> 'end')::timestamptz <> (b.v ->> 'end')::timestamptz
    )
  );

  if entries_changed then
    if jsonb_array_length(existing_json) > 0 and coalesce(btrim(p_reason), '') = '' then raise exception 'Ange orsak till ändringen.'; end if;
    if jsonb_array_length(merged) > 10 then raise exception 'Högst 10 arbets- och rastpass per dag.'; end if;
    for existing_entry in select * from attendance_entries where user_id = actor.id and end_time is not null and sthlm_date(start_time) = p_date order by start_time for update loop
      perform attendance_guard_change(actor.id, actor.id, sthlm_date(existing_entry.start_time), sthlm_date(existing_entry.end_time), p_reason);
      perform attendance_log(existing_entry, 'delete', to_jsonb(existing_entry), coalesce(btrim(p_reason), 'Dagen omregistrerades'));
      delete from attendance_entries where id = existing_entry.id;
    end loop;
    perform attendance_add_entries(
      (select jsonb_agg(jsonb_build_object('type', m ->> 'type', 'start', m ->> 'start', 'end', m ->> 'end', 'comment', '') order by (m ->> 'start')::timestamptz) from jsonb_array_elements(merged) m),
      null, coalesce(nullif(btrim(p_reason), ''), 'Dag registrerad manuellt')
    );
  end if;

  -- Aktivitetspass: uppdatera de som finns kvar (behåller rapportkopplingen), skapa nya och ta bort resten.
  for item in select value from jsonb_array_elements(p_rows) loop
    if coalesce(nullif(item ->> 'kind', ''), 'work') <> 'work' then continue; end if;
    row_project := nullif(item ->> 'project_id', '')::uuid;
    row_task := nullif(item ->> 'task_id', '')::uuid;
    row_category := nullif(item ->> 'category_id', '')::uuid;
    if row_project is null and row_category is null then continue; end if;
    v_id := nullif(item ->> 'id', '')::uuid;
    v_start := (item ->> 'start')::timestamptz;
    v_end := (item ->> 'end')::timestamptz;
    select * into sess from assignment_sessions where id = v_id;
    if sess.id is not null then
      if sess.user_id <> actor.id then raise exception 'Åtgärden nekas.' using errcode = '42501'; end if;
      update assignment_sessions
      set project_id = row_project, task_id = row_task, category_id = row_category, started_at = v_start, ended_at = v_end,
          waiting_started_at = null,
          report_id = case when project_id is not distinct from row_project then report_id else null end
      where id = sess.id;
      keep_ids := keep_ids || sess.id;
    else
      v_id := coalesce(v_id, gen_random_uuid());
      insert into assignment_sessions (id, org_id, user_id, project_id, task_id, category_id, started_at, ended_at)
      values (v_id, actor.org_id, actor.id, row_project, row_task, row_category, v_start, v_end);
      keep_ids := keep_ids || v_id;
    end if;
    segments := segments + 1;
  end loop;
  delete from assignment_sessions
  where user_id = actor.id and ended_at is not null and sthlm_date(started_at) = p_date and not (id = any (keep_ids));

  return jsonb_build_object('date', p_date, 'entries_changed', entries_changed, 'segments', segments);
end;
$$;
revoke all on function day_register(date, jsonb, text) from public, anon;
grant execute on function day_register(date, jsonb, text) to authenticated;

-- ============================================================
-- Stämpla ut stänger också det pågående aktivitetspasset.
-- (Samma funktion som i 0028 med ett extra steg i slutet.)
-- ============================================================
create or replace function attendance_clock_transition(
  p_id uuid,
  p_action text,
  p_expected uuid,
  p_event timestamptz,
  p_comment text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  actor profiles;
  current_entry attendance_entries;
  next_entry attendance_entries;
  receipt attendance_clock_operations;
  closing text := btrim(coalesce(p_comment, ''));
  result jsonb;
begin
  select * into actor from profiles where id = auth.uid() and status = 'aktiv';
  if actor.id is null or actor.org_id is null then raise exception 'Stämpling nekad.' using errcode = '42501'; end if;
  if p_id is null or p_event is null or not isfinite(p_event) or p_event > now() + interval '5 minutes'
     or p_event < now() - coalesce(nullif(current_setting('app.max_clock_skew', true), ''), '15 minutes')::interval
     or p_action is null or p_action not in ('clockin', 'clockout', 'break', 'lunch', 'resume') or length(closing) > 10000 then
    raise exception 'Ogiltig stämpling.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('attendance-clock:' || actor.id::text, 0));

  select * into receipt from attendance_clock_operations where id = p_id;
  if receipt.id is not null then
    if receipt.user_id is distinct from actor.id then raise exception 'Stämpling nekad.' using errcode = '42501'; end if;
    return receipt.result;
  end if;

  select * into current_entry from attendance_entries where user_id = actor.id and end_time is null for update;
  if current_entry.id is distinct from p_expected then raise exception 'CLOCK_STATE_CONFLICT' using errcode = '23505'; end if;
  if current_entry.id is null and exists (select 1 from attendance_entries where user_id = actor.id and end_time > p_event) then
    raise exception 'CLOCK_STATE_CONFLICT' using errcode = '23505';
  end if;
  if p_action = 'clockin' and current_entry.id is not null then raise exception 'CLOCK_STATE_CONFLICT' using errcode = '23505'; end if;
  if p_action <> 'clockin' and current_entry.id is null then raise exception 'Ingen pågående stämpling.'; end if;
  if current_entry.id is not null and p_event <= current_entry.start_time then raise exception 'Tiden ligger före det pågående passet.'; end if;
  if p_action in ('break', 'lunch') and current_entry.entry_type <> 'work' then raise exception 'Du är redan på rast.'; end if;
  if p_action = 'resume' and current_entry.entry_type = 'work' then raise exception 'Ingen pågående rast.'; end if;

  perform attendance_guard_change(
    actor.id, actor.id,
    sthlm_date(coalesce(current_entry.start_time, p_event)), sthlm_date(p_event), null
  );

  if current_entry.id is not null then
    update attendance_entries
    set end_time = p_event,
        total_minutes = greatest(floor(extract(epoch from (p_event - start_time)) / 60)::integer, 0),
        comment = case
          when closing <> '' and p_action in ('clockout', 'break', 'lunch') and entry_type = 'work'
            then case when btrim(comment) = '' then closing else btrim(comment) || E'\n' || closing end
          else comment end,
        updated_at = now()
    where id = current_entry.id;
  end if;

  if p_action = 'clockout' then
    -- Pågående aktivitet avslutas när man stämplar ut.
    update assignment_sessions
    set ended_at = greatest(p_event, started_at),
        waiting_minutes = waiting_minutes + case when waiting_started_at is null then 0
          else greatest(floor(extract(epoch from (greatest(p_event, started_at) - waiting_started_at)) / 60)::int, 0) end,
        waiting_started_at = null
    where user_id = actor.id and ended_at is null;
  end if;

  if p_action <> 'clockout' then
    insert into attendance_entries (id, org_id, user_id, entry_type, start_time, source, comment, created_by)
    values (
      p_id, actor.org_id, actor.id,
      case when p_action in ('break', 'lunch') then p_action else 'work' end,
      p_event, 'clock',
      case when p_action = 'clockin' then closing else '' end,
      actor.id
    ) returning * into next_entry;
  end if;

  result := jsonb_build_object(
    'operation', p_id,
    'closed', current_entry.id,
    'current', case when next_entry.id is null then null else to_jsonb(next_entry) end,
    'event_at', p_event
  );
  insert into attendance_clock_operations (id, user_id, result) values (p_id, actor.id, result);
  return result;
end;
$$;
revoke all on function attendance_clock_transition(uuid, text, uuid, timestamptz, text) from public, anon;
grant execute on function attendance_clock_transition(uuid, text, uuid, timestamptz, text) to authenticated;

notify pgrst, 'reload schema';
