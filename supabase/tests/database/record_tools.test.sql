-- The chat hand's view of the record (20261209900000_record_tools.sql, every-agent-answers-in-chat.md
-- PR 3): listing a folder of the copy and searching its text, for one organisation, never climbing
-- out of the record, and the engine's only.
begin;
select plan(18);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'carla@example.com');
insert into public.organizations (id, slug, name) values
  ('10000000-0000-0000-0000-000000000001', 'panaderia', 'Panadería'),
  ('10000000-0000-0000-0000-000000000002', 'taller', 'Taller');
insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000c', 'owner', 'Carla');

insert into public.record_files (org_id, path, content, sha, size, updated_at) values
  ('10000000-0000-0000-0000-000000000001', 'README.md', 'La panadería.', 'a0', 14, '2026-12-01'),
  ('10000000-0000-0000-0000-000000000001', 'contabilidad/2026.beancount', E'2026-11-01 * "GCP" "Noviembre"\n  Gastos:Nube  41,20 EUR\n2026-11-03 * "Harina"\n  Gastos:Compras  100% 80 EUR', 'a1', 100, '2026-12-02'),
  ('10000000-0000-0000-0000-000000000001', 'contabilidad/facturas/acme.md', 'Factura de gcp_acme.', 'a2', 20, '2026-12-03'),
  ('10000000-0000-0000-0000-000000000001', 'marca/logo.png', null, 'a3', 20480, '2026-12-04'),
  ('10000000-0000-0000-0000-000000000002', 'contabilidad/2026.beancount', '2026-11-01 * "GCP" del taller', 'b1', 30, '2026-12-05');

-- Listing a folder ----------------------------------------------------------------------------------

select is(
  (select array_agg(name || ':' || is_folder || ':' || files || ':' || size || ':' || has_text) from public.list_record_folder('10000000-0000-0000-0000-000000000001')),
  array['contabilidad:true:2:120:true', 'marca:true:1:20480:false', 'README.md:false:1:14:true'],
  'the root lists its folders first, with how many files and bytes they hold, then its files');
select is(
  (select array_agg(name || ':' || is_folder) from public.list_record_folder('10000000-0000-0000-0000-000000000001', 'contabilidad/')),
  array['facturas:true', '2026.beancount:false'], 'a folder lists only its direct contents');
select is(
  (select updated_at from public.list_record_folder('10000000-0000-0000-0000-000000000001') where name = 'contabilidad'),
  '2026-12-03'::timestamptz, 'a folder says when anything in it last changed');
select is(
  (select count(*)::int from public.list_record_folder('10000000-0000-0000-0000-000000000001', 'no-existe/')),
  0, 'a folder that is not there lists nothing');
select is(
  (select count(*)::int from public.list_record_folder('10000000-0000-0000-0000-000000000001', '', 1)),
  1, 'a listing stops at its limit');
select throws_ok(
  $$ select * from public.list_record_folder('10000000-0000-0000-0000-000000000001', 'contabilidad/../') $$,
  '22023', null, 'a listing never climbs out of the record');
select throws_ok(
  $$ select * from public.list_record_folder('10000000-0000-0000-0000-000000000001', 'contabilidad') $$,
  '22023', null, 'a folder ends in /');

-- Searching -----------------------------------------------------------------------------------------

select is(
  (select array_agg(path || ':' || line_no) from public.search_record_files('10000000-0000-0000-0000-000000000001', 'gcp')),
  array['contabilidad/2026.beancount:1', 'contabilidad/facturas/acme.md:1'],
  'the search finds the lines holding the text, in any case, with file and line number');
select is(
  (select line from public.search_record_files('10000000-0000-0000-0000-000000000001', 'gastos:nube')),
  '  Gastos:Nube  41,20 EUR', '... and gives the line itself');
select is(
  (select array_agg(path) from public.search_record_files('10000000-0000-0000-0000-000000000001', 'gcp', 'contabilidad/facturas/')),
  array['contabilidad/facturas/acme.md'], 'a search may stay in one folder');
select is(
  (select array_agg(path || ':' || line_no) from public.search_record_files('10000000-0000-0000-0000-000000000001', '1%2')),
  null, 'a % is taken literally');
select is(
  (select array_agg(path || ':' || line_no) from public.search_record_files('10000000-0000-0000-0000-000000000001', '100% 8')),
  array['contabilidad/2026.beancount:4'], '... and found as itself');
select is(
  (select array_agg(path) from public.search_record_files('10000000-0000-0000-0000-000000000001', 'g_p')),
  null, '... and so is a _');
select is(
  (select count(*)::int from public.search_record_files('10000000-0000-0000-0000-000000000001', 'taller')),
  0, 'another organisation''s record is never found');
select throws_ok(
  $$ select * from public.search_record_files('10000000-0000-0000-0000-000000000001', 'g') $$,
  '22023', null, 'a search needs two characters');
select throws_ok(
  $$ select * from public.search_record_files('10000000-0000-0000-0000-000000000001', 'gcp', '../') $$,
  '22023', null, 'a search never climbs out of the record');

-- Only the engine -----------------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select throws_ok(
  $$ select * from public.list_record_folder('10000000-0000-0000-0000-000000000001') $$,
  '42501', null, 'a member cannot list through the engine''s function, not even their own organisation''s');
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select throws_ok(
  $$ select * from public.search_record_files('10000000-0000-0000-0000-000000000001', 'gcp') $$,
  '42501', null, 'another organisation''s member cannot search it');

select * from finish();
rollback;
