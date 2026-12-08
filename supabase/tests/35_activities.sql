\set ON_ERROR_STOP off
\set QUIET on
-- Aktiviteter på stämpelklockan: byt aktivitet, kategorier, stämpla ut stänger aktivitet, registrera/fördela dag.
select t.mk_user(u, e) from (values
  ('f1000000-0000-0000-0000-0000000000a1'::uuid, 'a-emp@t.test'),
  ('f1000000-0000-0000-0000-0000000000a2'::uuid, 'a-emp2@t.test'),
  ('f1000000-0000-0000-0000-0000000000a3'::uuid, 'a-admin@t.test')
) as v(u, e);
insert into organizations (id, name) values ('f3000000-0000-0000-0000-000000000001', 'Aktivitet-org');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('f1000000-0000-0000-0000-0000000000a1', 'f3000000-0000-0000-0000-000000000001', 'Anna', 'a-emp@t.test', 'lasare', 'aktiv'),
  ('f1000000-0000-0000-0000-0000000000a2', 'f3000000-0000-0000-0000-000000000001', 'Bo', 'a-emp2@t.test', 'lasare', 'aktiv'),
  ('f1000000-0000-0000-0000-0000000000a3', 'f3000000-0000-0000-0000-000000000001', 'Admin', 'a-admin@t.test', 'admin', 'aktiv');
insert into customers (id, org_id, company_name) values ('f4000000-0000-0000-0000-000000000001', 'f3000000-0000-0000-0000-000000000001', 'Kund A');
insert into projects (id, org_id, project_number, name, customer_id, status, price, cost) values
  ('f5000000-0000-0000-0000-000000000001', 'f3000000-0000-0000-0000-000000000001', 'A-0001', 'Projekt 1', 'f4000000-0000-0000-0000-000000000001', 'Bokad', 1, 1),
  ('f5000000-0000-0000-0000-000000000002', 'f3000000-0000-0000-0000-000000000001', 'A-0002', 'Projekt 2', 'f4000000-0000-0000-0000-000000000001', 'Bokad', 1, 1),
  ('f5000000-0000-0000-0000-000000000003', 'f3000000-0000-0000-0000-000000000001', 'A-0003', 'Avbokat', 'f4000000-0000-0000-0000-000000000001', 'Avbokad', 1, 1);
insert into activity_categories (id, org_id, label) values
  ('f6000000-0000-0000-0000-000000000001', 'f3000000-0000-0000-0000-000000000001', 'Kontor'),
  ('f6000000-0000-0000-0000-000000000002', 'f3000000-0000-0000-0000-000000000001', 'Gammal kategori');
update activity_categories set active = false where id = 'f6000000-0000-0000-0000-000000000002';

set role authenticated;

-- Kategorier: alla i organisationen läser, bara admin ändrar
select t.as_user('f1000000-0000-0000-0000-0000000000a1');
select t.ok('anställd läser kategorier', (select count(*) from activity_categories) = 2);
select t.fails('anställd kan inte skapa kategori', $$insert into activity_categories (org_id, label) values ('f3000000-0000-0000-0000-000000000001', 'Egen')$$);
select t.as_user('f1000000-0000-0000-0000-0000000000a3');
insert into activity_categories (org_id, label, sort_order) values ('f3000000-0000-0000-0000-000000000001', 'Lager', 2);
select t.ok('admin kan skapa kategori', (select count(*) from activity_categories) = 3);
update activity_categories set label = 'Lager och verkstad' where label = 'Lager';
select t.ok('admin kan byta namn', exists (select 1 from activity_categories where label = 'Lager och verkstad'));

-- Byt aktivitet
select t.as_user('f1000000-0000-0000-0000-0000000000a1');
select t.fails('aktivitet kräver instämpling', $$select activity_switch('f7000000-0000-0000-0000-000000000001', 'f5000000-0000-0000-0000-000000000001')$$, 'Stämpla in');
select attendance_clock_transition('f8000000-0000-0000-0000-000000000001', 'clockin', null, now() - interval '5 minutes', '');
select t.ok('instämplad kan starta uppdrag', (activity_switch('f7000000-0000-0000-0000-000000000001', 'f5000000-0000-0000-0000-000000000001', null, null, now() - interval '4 minutes')).ended_at is null);
select t.ok('omförsök med samma id ger ingen dubblett', (activity_switch('f7000000-0000-0000-0000-000000000001', 'f5000000-0000-0000-0000-000000000001')).id is not null and (select count(*) from assignment_sessions) = 1);
select t.fails('både projekt och kategori nekas', $$select activity_switch('f7000000-0000-0000-0000-000000000002', 'f5000000-0000-0000-0000-000000000002', null, 'f6000000-0000-0000-0000-000000000001')$$, 'antingen');
select t.fails('varken projekt eller kategori nekas', $$select activity_switch('f7000000-0000-0000-0000-000000000002')$$, 'antingen');
select t.fails('avbokat projekt nekas', $$select activity_switch('f7000000-0000-0000-0000-000000000002', 'f5000000-0000-0000-0000-000000000003')$$, 'avbokad');
select t.fails('inaktiv kategori nekas', $$select activity_switch('f7000000-0000-0000-0000-000000000002', null, null, 'f6000000-0000-0000-0000-000000000002')$$, 'inaktiv');
select activity_switch('f7000000-0000-0000-0000-000000000003', null, null, 'f6000000-0000-0000-0000-000000000001', now() - interval '2 minutes');
select t.ok('byte stänger förra aktiviteten', (select ended_at is not null from assignment_sessions where id = 'f7000000-0000-0000-0000-000000000001'));
select t.ok('bara en aktivitet pågår', (select count(*) from assignment_sessions where ended_at is null) = 1);
select t.ok('ny aktivitet är kategorin Kontor', (select category_id is not null and project_id is null from assignment_sessions where ended_at is null));
select t.ok('byte till samma aktivitet är ofarligt', (activity_switch('f7000000-0000-0000-0000-000000000004', null, null, 'f6000000-0000-0000-0000-000000000001')).id = 'f7000000-0000-0000-0000-000000000003');
select t.fails('direkt skrivning nekas', $$update assignment_sessions set category_id = null$$);
select t.as_user('f1000000-0000-0000-0000-0000000000a2');
select t.ok('kollega ser inte andras aktiviteter', (select count(*) from assignment_sessions) = 0);

-- Rapport från ett uppdrag
select t.as_user('f1000000-0000-0000-0000-0000000000a1');
select t.fails('kategori kan inte rapporteras', $$select activity_report('f7000000-0000-0000-0000-000000000003', '{"id":"f9000000-0000-0000-0000-000000000001","report_date":"2026-10-14","hours":1}'::jsonb)$$, 'projekt');
select t.ok('uppdrag kan rapporteras utan att stängas', (activity_report('f7000000-0000-0000-0000-000000000001', '{"id":"f9000000-0000-0000-0000-000000000001","report_date":"2026-10-14","hours":0.5}'::jsonb) ->> 'report_id') = 'f9000000-0000-0000-0000-000000000001');
select t.ok('omförsök ger samma rapport utan dubblett', (activity_report('f7000000-0000-0000-0000-000000000001', '{"id":"f9000000-0000-0000-0000-000000000009","report_date":"2026-10-14","hours":9}'::jsonb) ->> 'report_id') = 'f9000000-0000-0000-0000-000000000001'
  and (select count(*) from work_reports where performer_profile_id = 'f1000000-0000-0000-0000-0000000000a1') = 1);

-- Stämpla ut stänger aktiviteten
select attendance_clock_transition('f8000000-0000-0000-0000-000000000002', 'clockout', 'f8000000-0000-0000-0000-000000000001', now(), '');
select t.ok('utstämpling avslutar pågående aktivitet', (select count(*) from assignment_sessions where ended_at is null) = 0);

-- Registrera/fördela dag: 06-10 uppdrag 1, 10-15 uppdrag 2, 15-16 rast, 16-18 kategori
reset role;
delete from assignment_sessions;
delete from attendance_entries;
set role authenticated;
select t.as_user('f1000000-0000-0000-0000-0000000000a1');
select t.ok('registrerar dag med uppdrag, rast och kategori',
  (day_register((current_date - 3), jsonb_build_array(
    jsonb_build_object('kind','work','start',(current_date - 3)::timestamp at time zone 'Europe/Stockholm' + interval '6 hours','end',(current_date - 3)::timestamp at time zone 'Europe/Stockholm' + interval '10 hours','project_id','f5000000-0000-0000-0000-000000000001'),
    jsonb_build_object('kind','work','start',(current_date - 3)::timestamp at time zone 'Europe/Stockholm' + interval '10 hours','end',(current_date - 3)::timestamp at time zone 'Europe/Stockholm' + interval '15 hours','project_id','f5000000-0000-0000-0000-000000000002'),
    jsonb_build_object('kind','break','start',(current_date - 3)::timestamp at time zone 'Europe/Stockholm' + interval '15 hours','end',(current_date - 3)::timestamp at time zone 'Europe/Stockholm' + interval '16 hours'),
    jsonb_build_object('kind','work','start',(current_date - 3)::timestamp at time zone 'Europe/Stockholm' + interval '16 hours','end',(current_date - 3)::timestamp at time zone 'Europe/Stockholm' + interval '18 hours','category_id','f6000000-0000-0000-0000-000000000001')
  ), null) ->> 'segments') = '3');
select t.ok('närvaron blir arbete 06-15, rast 15-16, arbete 16-18 (angränsande arbete slås ihop)',
  (select count(*) from attendance_entries where user_id = 'f1000000-0000-0000-0000-0000000000a1') = 3
  and (select sum(total_minutes) from attendance_entries where user_id = 'f1000000-0000-0000-0000-0000000000a1' and entry_type = 'work') = 660
  and (select total_minutes from attendance_entries where user_id = 'f1000000-0000-0000-0000-0000000000a1' and entry_type = 'break') = 60);
select t.ok('tre aktivitetspass skapades', (select count(*) from assignment_sessions where ended_at is not null) = 3);
select t.ok('ändringen loggades', (select count(*) from attendance_audit where user_id = 'f1000000-0000-0000-0000-0000000000a1' and action = 'create') = 3);

-- Fördela om samma dag utan att ändra tiderna: närvaron rörs inte och ingen orsak krävs
select t.ok('byte av aktivitet utan ändrade tider rör inte närvaron',
  (day_register((current_date - 3), (select jsonb_agg(jsonb_build_object('id', s.id, 'kind', 'work', 'start', s.started_at, 'end', s.ended_at, 'category_id', case when s.project_id is not null then 'f6000000-0000-0000-0000-000000000001' else s.category_id::text end, 'project_id', null) order by s.started_at) from assignment_sessions s) || jsonb_build_array(jsonb_build_object('kind','break','start',(current_date - 3)::timestamp at time zone 'Europe/Stockholm' + interval '15 hours','end',(current_date - 3)::timestamp at time zone 'Europe/Stockholm' + interval '16 hours')), null) ->> 'entries_changed') = 'false'
  and (select count(*) from attendance_audit where user_id = 'f1000000-0000-0000-0000-0000000000a1' and action = 'delete') = 0);

-- Ändrade tider kräver orsak
select t.fails('ändrade tider på befintlig dag kräver orsak', $$select day_register(current_date - 3, jsonb_build_array(jsonb_build_object('kind','work','start',(current_date - 3)::timestamp at time zone 'Europe/Stockholm' + interval '7 hours','end',(current_date - 3)::timestamp at time zone 'Europe/Stockholm' + interval '12 hours','category_id','f6000000-0000-0000-0000-000000000001')), null)$$, 'orsak');
create temp table dr as select day_register(current_date - 3, jsonb_build_array(jsonb_build_object('kind','work','start',(current_date - 3)::timestamp at time zone 'Europe/Stockholm' + interval '7 hours','end',(current_date - 3)::timestamp at time zone 'Europe/Stockholm' + interval '12 hours','category_id','f6000000-0000-0000-0000-000000000001')), 'Rättade dagen') as r;
select t.ok('ändrade tider med orsak ersätter dagen',
  (select r ->> 'entries_changed' from dr) = 'true'
  and (select count(*) from attendance_entries where user_id = 'f1000000-0000-0000-0000-0000000000a1') = 1
  and (select count(*) from assignment_sessions) = 1);

-- Valideringar
select t.fails('överlappande rader nekas', $$select day_register(current_date - 5, jsonb_build_array(jsonb_build_object('kind','work','start',(current_date - 5)::timestamp at time zone 'Europe/Stockholm' + interval '7 hours','end',(current_date - 5)::timestamp at time zone 'Europe/Stockholm' + interval '12 hours'), jsonb_build_object('kind','break','start',(current_date - 5)::timestamp at time zone 'Europe/Stockholm' + interval '11 hours','end',(current_date - 5)::timestamp at time zone 'Europe/Stockholm' + interval '12 hours')), null)$$, 'överlapp');
select t.fails('rader utanför datumet nekas', $$select day_register(current_date - 5, jsonb_build_array(jsonb_build_object('kind','work','start',(current_date - 6)::timestamp at time zone 'Europe/Stockholm' + interval '23 hours','end',(current_date - 5)::timestamp at time zone 'Europe/Stockholm' + interval '2 hours')), null)$$, 'inom');
select t.fails('rast med uppdrag nekas', $$select day_register(current_date - 5, jsonb_build_array(jsonb_build_object('kind','break','start',(current_date - 5)::timestamp at time zone 'Europe/Stockholm' + interval '7 hours','end',(current_date - 5)::timestamp at time zone 'Europe/Stockholm' + interval '8 hours','category_id','f6000000-0000-0000-0000-000000000001')), null)$$, 'rast');
select t.fails('framtida tid nekas', $$select day_register(current_date + 3, jsonb_build_array(jsonb_build_object('kind','work','start',(current_date + 3)::timestamp at time zone 'Europe/Stockholm' + interval '7 hours','end',(current_date + 3)::timestamp at time zone 'Europe/Stockholm' + interval '8 hours')), null)$$, 'framtiden');
select t.fails('projekt i annan organisation nekas', $$select day_register(current_date - 5, jsonb_build_array(jsonb_build_object('kind','work','start',(current_date - 5)::timestamp at time zone 'Europe/Stockholm' + interval '7 hours','end',(current_date - 5)::timestamp at time zone 'Europe/Stockholm' + interval '8 hours','project_id','00000000-0000-0000-0000-00000000dead')), null)$$, 'hittades inte');
create temp table anna_sess as select id from assignment_sessions limit 1;
select t.as_user('f1000000-0000-0000-0000-0000000000a2');
select t.fails('kollega kan inte ändra andras aktivitet via id', $$select day_register(current_date - 3, jsonb_build_array(jsonb_build_object('id', (select id from anna_sess), 'kind','work','start',(current_date - 3)::timestamp at time zone 'Europe/Stockholm' + interval '7 hours','end',(current_date - 3)::timestamp at time zone 'Europe/Stockholm' + interval '8 hours','category_id','f6000000-0000-0000-0000-000000000001')), null)$$);
select t.ok('kollegan påverkades inte', (select count(*) from assignment_sessions) = 0);
