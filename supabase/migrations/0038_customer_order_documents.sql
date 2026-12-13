-- Kunden kan bifoga sitt orderunderlag (LTC/order-PDF) till en egen bokning, även medan bokningen väntar på godkännande.
-- Dokumentet sparas med kategori "Order" och synlighet "customer"; JK granskar och prissätter bokningen som vanligt.
create or replace function customer_add_order_document(p_project_id uuid, p_document jsonb)
returns documents
language plpgsql
security definer
set search_path = public
as $$
declare
  customer_user customer_users;
  target_project projects;
  created_document documents;
begin
  select * into customer_user from customer_users where id = auth.uid() and status = 'aktiv';
  if customer_user.id is null then
    raise exception 'Kundkontot är inte aktivt.';
  end if;

  select * into target_project from projects
  where id = p_project_id and customer_id = customer_user.customer_id and org_id = customer_user.org_id;
  if target_project.id is null then
    raise exception 'Bokningen kunde inte hittas.';
  end if;
  if coalesce(target_project.booking_approval_status, 'Godkänd') = 'Avvisad' then
    raise exception 'Bokningen är avvisad.';
  end if;

  insert into documents (
    project_id, file_name, file_type, category, storage_path, file_url, file_size,
    uploaded_at, uploaded_by, uploaded_by_name, visibility, comment
  ) values (
    p_project_id,
    p_document->>'file_name',
    p_document->>'file_type',
    'Order',
    p_document->>'storage_path',
    p_document->>'file_url',
    nullif(p_document->>'file_size', '')::bigint,
    now(),
    null,
    customer_user.full_name,
    'customer',
    coalesce(p_document->>'comment', 'Orderunderlag uppladdat av kund i kundportalen.')
  ) returning * into created_document;

  return created_document;
end;
$$;

revoke all on function customer_add_order_document(uuid, jsonb) from public;
grant execute on function customer_add_order_document(uuid, jsonb) to authenticated;
