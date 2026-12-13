-- Offertunderlag per projekt (ekonomifliken): kostnad (JK:s inköp) och utpris (till kunden) per post.
-- Tabellen är endast läsbar/skrivbar för personal med ekonomibehörighet. Kunder och transportörer når den aldrig,
-- så JK:s kostnader kan inte läcka via kundportalen. PDF-offerten som skickas till kunden innehåller bara utpriserna.
create table if not exists project_quotes (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  project_id uuid not null references projects(id) on delete cascade,
  lines jsonb not null default '[]'::jsonb,
  valid_days integer not null default 30 check (valid_days between 1 and 365),
  notes text,
  updated_by uuid references profiles(id),
  updated_at timestamptz not null default now(),
  unique (project_id)
);

alter table project_quotes enable row level security;

create policy "finance staff read project quotes" on project_quotes for select
  using (can_edit_finance() and org_id = current_org_id());
create policy "finance staff insert project quotes" on project_quotes for insert
  with check (can_edit_finance() and org_id = current_org_id()
    and exists (select 1 from projects p where p.id = project_id and p.org_id = current_org_id()));
create policy "finance staff update project quotes" on project_quotes for update
  using (can_edit_finance() and org_id = current_org_id())
  with check (can_edit_finance() and org_id = current_org_id());
create policy "finance staff delete project quotes" on project_quotes for delete
  using (can_edit_finance() and org_id = current_org_id());
