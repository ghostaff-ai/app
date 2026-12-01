-- The record's copy (20261201800000_record_files.sql, every-agent-answers-in-chat.md PR 1): every
-- member reads their organisation's files, an agent's own folders only whoever may see the agent,
-- another organisation's member nothing; nobody but the engine writes it or searches the memory in
-- it. The view `memories` keeps the app builds from before reading the memory as they did.
begin;
select plan(28);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'beto@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'carla@example.com');
insert into public.organizations (id, slug, name) values
  ('10000000-0000-0000-0000-000000000001', 'panaderia', 'Panadería'),
  ('10000000-0000-0000-0000-000000000002', 'taller', 'Taller');
insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'member', 'Beto'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000c', 'owner', 'Carla');
insert into public.agents (id, org_id, name, ghost, department, slug) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Finanzas', 'finanzas', 'finanzas', 'finanzas'),
  ('30000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'Legal', 'finanzas', 'finanzas', 'le_gal');
-- Beto may not see Legal.
insert into public.agent_access (org_id, agent_id, user_id, level) values
  ('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000b', 'none');

insert into public.record_files (org_id, path, content, sha, size, updated_by) values
  ('10000000-0000-0000-0000-000000000001', 'contabilidad/2026.beancount', '2026-11-01 * "GCP"', 'c1', 18, null),
  ('10000000-0000-0000-0000-000000000001', 'marca/logo.png', null, 'c2', 20480, null),
  ('10000000-0000-0000-0000-000000000001', 'memoria/empresa/proveedores/gestoria.md', 'Trabajamos con la Gestoría López desde 2024.', 'c3', 45, 'Secretaría (por Ana)'),
  ('10000000-0000-0000-0000-000000000001', 'memoria/empresa/facturas/2026-10-acme.md', 'Factura de Acme, octubre: 1.200 €.', 'c4', 36, null),
  ('10000000-0000-0000-0000-000000000001', 'memoria/agentes/finanzas/informe.md', 'El informe, los viernes y en tres líneas.', 'c5', 41, 'Finanzas (por Ana)'),
  ('10000000-0000-0000-0000-000000000001', 'agentes/finanzas/AGENTS.md', 'Llevas las cuentas.', 'c6', 19, null),
  ('10000000-0000-0000-0000-000000000001', 'memoria/agentes/le_gal/contratos.md', 'Revisar cláusulas de permanencia.', 'c7', 33, null),
  ('10000000-0000-0000-0000-000000000001', 'agentes/le_gal/AGENTS.md', 'Revisas contratos.', 'c8', 18, null),
  ('10000000-0000-0000-0000-000000000001', 'memoria/agentes/nadie/nota.md', 'De un agente que ya no está.', 'c9', 28, null),
  ('10000000-0000-0000-0000-000000000002', 'memoria/empresa/taller.md', 'El taller abre a las 8.', 'd1', 23, null);

-- Its shape ---------------------------------------------------------------------------------------

select is((select agent_slug from public.record_files where path = 'memoria/agentes/le_gal/contratos.md'), 'le_gal', 'an agent''s memory belongs to its slug');
select is((select agent_slug from public.record_files where path = 'agentes/finanzas/AGENTS.md'), 'finanzas', '... and so does its work folder');
select is((select agent_slug from public.record_files where path = 'memoria/empresa/proveedores/gestoria.md'), null, 'the organisation''s memory belongs to no agent');
select throws_ok(
  $$ insert into public.record_files (org_id, path, content, sha, size) values ('10000000-0000-0000-0000-000000000001', 'memoria/../fuera.md', 'x', 's', 1) $$,
  '23514', null, 'a path never leaves the record');
select throws_ok(
  $$ insert into public.record_files (org_id, path, content, sha, size) values ('10000000-0000-0000-0000-000000000001', '/raiz.md', 'x', 's', 1) $$,
  '23514', null, 'nor starts at a slash');
select throws_ok(
  $$ insert into public.record_files (org_id, path, content, sha, size) values ('10000000-0000-0000-0000-000000000001', 'grande.txt', repeat('x', 1048577), 's', 1048577) $$,
  '23514', null, 'a file''s text is 1 MB at most');
select lives_ok(
  $$ insert into public.record_files (org_id, path, content, sha, size) values ('10000000-0000-0000-0000-000000000001', 'enorme.csv', null, 's', 5000000) $$,
  'a bigger file is listed with its size and no text');

-- The engine's search over one memory store --------------------------------------------------------

select is(
  (select array_agg(path order by path) from public.search_record_memory('10000000-0000-0000-0000-000000000001', 'memoria/empresa/', array['GESTORÍA', 'lópez'])),
  array['proveedores/gestoria.md'], 'the search finds the files holding every word, in any case, by their path in the store');
select is(
  (select count(*)::int from public.search_record_memory('10000000-0000-0000-0000-000000000001', 'memoria/empresa/', array['factura', 'gestoría'])),
  0, 'every word, not any');
select is(
  (select array_agg(path) from public.search_record_memory('10000000-0000-0000-0000-000000000001', 'memoria/agentes/finanzas/', array['viernes'])),
  array['informe.md'], 'one agent''s store, the same way');
select is(
  (select count(*)::int from public.search_record_memory('10000000-0000-0000-0000-000000000001', 'memoria/empresa/', array['empresa'])),
  0, 'the store''s own folder is not a word of its files');
select is(
  (select count(*)::int from public.search_record_memory('10000000-0000-0000-0000-000000000001', 'memoria/empresa/', array['taller'])),
  0, 'another organisation''s memory is never found');
select throws_ok(
  $$ select * from public.search_record_memory('10000000-0000-0000-0000-000000000001', 'contabilidad/', array['GCP']) $$,
  '22023', null, 'the search is over the memory only');
select throws_ok(
  $$ select * from public.search_record_memory('10000000-0000-0000-0000-000000000001', 'memoria/../', array['GCP']) $$,
  '22023', null, '... and never climbs out of it');

-- A member ------------------------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select is(
  (select array_agg(path::text order by path) from public.record_files),
  array['agentes/finanzas/AGENTS.md', 'contabilidad/2026.beancount', 'enorme.csv', 'marca/logo.png',
        'memoria/agentes/finanzas/informe.md', 'memoria/agentes/nadie/nota.md',
        'memoria/empresa/facturas/2026-10-acme.md', 'memoria/empresa/proveedores/gestoria.md'],
  'a member reads the organisation''s record, but not the folders of an agent they may not see');
select throws_ok(
  $$ update public.record_files set content = 'otra cosa' where path = 'contabilidad/2026.beancount' $$,
  '42501', null, 'a member cannot change it from the app');
select throws_ok(
  $$ insert into public.record_files (org_id, path, content, sha, size) values ('10000000-0000-0000-0000-000000000001', 'nuevo.md', 'x', 's', 1) $$,
  '42501', null, 'nor add to it');
select throws_ok(
  $$ select * from public.search_record_memory('10000000-0000-0000-0000-000000000001', 'memoria/empresa/', array['factura']) $$,
  '42501', null, 'the search is the engine''s');
select is(
  (select array_agg(store || ':' || coalesce(agent_id::text, '-') || ':' || path order by store, path) from public.memories),
  array['agente:30000000-0000-0000-0000-000000000001:informe.md', 'empresa:-:facturas/2026-10-acme.md', 'empresa:-:proveedores/gestoria.md'],
  'the app builds from before read the memory through `memories`, as they did');
select is(
  (select content from public.memories where store = 'empresa' and path = 'proveedores/gestoria.md'),
  'Trabajamos con la Gestoría López desde 2024.', '... with its text');

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select is((select count(*)::int from public.record_files where agent_slug = 'le_gal'), 2, 'an owner reads every agent''s folders');
select is((select count(*)::int from public.memories where store = 'agente'), 2, '... and every agent''s memory through `memories`');
select throws_ok(
  $$ delete from public.record_files $$,
  '42501', null, 'an owner cannot delete it from the app either');

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select is(
  (select array_agg(path::text) from public.record_files),
  array['memoria/empresa/taller.md'], 'another organisation''s member reads only their own');
select is((select count(*)::int from public.memories where org_id = '10000000-0000-0000-0000-000000000001'), 0, '... through `memories` too');
select is(public.can_read_record_file('10000000-0000-0000-0000-000000000001', 'finanzas'), false, 'the check says nothing of another organisation''s agents');
select is(public.can_read_record_file('10000000-0000-0000-0000-000000000001', 'no-existe'), false, '... nor of its slugs');

set local role anon;
select throws_ok($$ select count(*) from public.record_files $$, '42501', null, 'anon reads nothing');

select * from finish();
rollback;
