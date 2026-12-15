-- Sparade räknesnurra-beräkningar. Den som skapar en beräkning ser den alltid. Den kan delas med kollegor (share_org)
-- och/eller med en kund (share_customer + customer_id). Kunden når aldrig tabellen direkt: den hämtar bara
-- kundsäkra sammanfattningar via list_customer_freight_calculations(), som saknar JK:s kostnader och marginal.
create table if not exists freight_calculations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  created_by uuid not null,
  created_by_name text not null default '',
  name text not null check (char_length(name) between 1 and 120),
  project_id uuid references projects(id) on delete set null,
  customer_id uuid references customers(id) on delete set null,
  -- Formulärvärden och indata (vikt, mått, avstånd, val). Innehåller inga priser.
  form jsonb not null,
  input jsonb not null,
  -- Kundsäker sammanfattning: ekipage, ingående tjänster och utpriser. Aldrig kostnader eller marginal.
  summary jsonb not null,
  total numeric not null default 0,
  complete boolean not null default false,
  share_org boolean not null default false,
  share_customer boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint freight_calculations_customer_share check (not share_customer or customer_id is not null)
);

create index if not exists freight_calculations_org_idx on freight_calculations (org_id, created_at desc);
create index if not exists freight_calculations_customer_idx on freight_calculations (customer_id) where share_customer;

alter table freight_calculations enable row level security;

create policy "staff read own or shared freight calculations" on freight_calculations for select
  using (org_id = current_org_id() and (created_by = auth.uid() or share_org or is_active_admin()));

create policy "staff insert freight calculations" on freight_calculations for insert
  with check (
    org_id = current_org_id() and created_by = auth.uid()
    and (customer_id is null or exists (select 1 from customers c where c.id = customer_id and c.org_id = current_org_id()))
  );

create policy "owner or admin update freight calculations" on freight_calculations for update
  using (org_id = current_org_id() and (created_by = auth.uid() or is_active_admin()))
  with check (
    org_id = current_org_id() and (created_by = auth.uid() or is_active_admin())
    and (customer_id is null or exists (select 1 from customers c where c.id = customer_id and c.org_id = current_org_id()))
  );

create policy "owner or admin delete freight calculations" on freight_calculations for delete
  using (org_id = current_org_id() and (created_by = auth.uid() or is_active_admin()));

-- Kundportalen: bara delade beräkningar för kundens eget företag, bara kundsäkra kolumner, bara om räknesnurran är påslagen.
create or replace function list_customer_freight_calculations()
returns table (id uuid, name text, created_at timestamptz, created_by_name text, summary jsonb)
language sql
security definer
set search_path = public
stable
as $$
  select f.id, f.name, f.created_at, f.created_by_name, f.summary
  from freight_calculations f
  join customers c on c.id = f.customer_id
  where f.share_customer
    and f.customer_id = current_customer_id()
    and f.org_id = current_customer_org_id()
    and c.freight_calculator_enabled
  order by f.created_at desc
  limit 50;
$$;

revoke all on function list_customer_freight_calculations() from public;
grant execute on function list_customer_freight_calculations() to authenticated;
