-- What the agents need in Google Cloud (20261230200000_google_resources.sql): owners add and remove, an agent's need shows to who may see
-- it, and declaring one is the engine's.
begin;
select plan(25);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'bea@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'carla@example.com');
insert into public.organizations (id, slug, name) values
  ('10000000-0000-0000-0000-000000000001', 'panaderia', 'Panadería'),
  ('10000000-0000-0000-0000-000000000002', 'taller', 'Taller');
insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'member', 'Bea'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000c', 'owner', 'Carla');
insert into public.agents (id, org_id, name, ghost, department, member_default, google_access) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Finanzas', 'finanzas', 'finanzas', 'none', 'own'),
  ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'SEO', 'redes', 'marketing', 'read', 'shared'),
  ('20000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', 'Correo', 'base', 'marketing', 'read', 'off');

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select lives_ok($$ select public.add_google_resource('10000000-0000-0000-0000-000000000001', 'panaderia-datos', 'query') $$, 'an owner adds a project to query in');
select lives_ok($$ select public.add_google_resource('10000000-0000-0000-0000-000000000001', 'panaderia-datos.ventas', 'read', '20000000-0000-0000-0000-000000000001', 'Las ventas del mes') $$, 'and a dataset one agent needs');
select lives_ok($$ select public.add_google_resource('10000000-0000-0000-0000-000000000001', 'gs://panaderia-fotos', 'write', '20000000-0000-0000-0000-000000000002') $$, 'and a bucket');
select lives_ok($$ select public.add_google_resource('10000000-0000-0000-0000-000000000001', 'panaderia-datos.ventas', 'write', '20000000-0000-0000-0000-000000000001') $$, 'the same again changes what it is needed for');
select results_eq(
  $$ select needs, why from public.google_resources where resource = 'panaderia-datos.ventas' $$,
  $$ values ('write', 'Las ventas del mes') $$, 'on the one row, keeping what for');
select throws_ok($$ select public.add_google_resource('10000000-0000-0000-0000-000000000001', 'panaderia-datos', 'read') $$, '23514', null, 'a project is to query in');
select throws_ok($$ select public.add_google_resource('10000000-0000-0000-0000-000000000001', 'panaderia-datos.ventas', 'query') $$, '23514', null, 'and only a project');
select throws_ok($$ select public.add_google_resource('10000000-0000-0000-0000-000000000001', 'gs://x/../y', 'read') $$, '23514', null, 'nothing that is not a resource');
select throws_ok($$ select public.add_google_resource('10000000-0000-0000-0000-000000000002', 'otro-proyecto', 'query') $$, '42501', null, 'nobody adds to another organisation');
select lives_ok($$ select public.set_google_project('10000000-0000-0000-0000-000000000001', 'panaderia-datos') $$, 'an owner names the project');
select throws_ok($$ select public.set_google_project('10000000-0000-0000-0000-000000000001', 'No Vale') $$, '23514', null, 'a real project id');
select throws_ok($$ update public.google_resources set access = 'write' $$, '42501', null, 'nobody writes what Google said');
select throws_ok($$ select public.declare_google_resource('20000000-0000-0000-0000-000000000001', 'panaderia-datos.nominas', 'read', 'x') $$, '42501', null, 'only the engine declares as an agent');

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select results_eq(
  $$ select resource from public.google_resources order by resource collate "C" $$,
  $$ values ('gs://panaderia-fotos'), ('panaderia-datos') $$, 'a member reads nothing an agent they can''t see needs');
select is((select project from public.google_settings), 'panaderia-datos', 'and the project');
select throws_ok($$ select public.add_google_resource('10000000-0000-0000-0000-000000000001', 'otro-proyecto', 'query') $$, '42501', null, 'a member adds none');
select throws_ok($$ select public.remove_google_resource((select id from public.google_resources where resource = 'gs://panaderia-fotos')) $$, '42501', null, 'nor removes one');

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select is_empty($$ select 1 from public.google_resources $$, 'another organisation''s owner reads nothing');

set local role service_role;
select lives_ok($$ select public.declare_google_resource('20000000-0000-0000-0000-000000000002', 'panaderia-datos.web', 'read', 'Las visitas') $$, 'the engine declares what an agent was refused');
select is((select added_by from public.google_resources where resource = 'panaderia-datos.web'), null, 'as the agent''s own words');
select lives_ok($$ select public.declare_google_resource('20000000-0000-0000-0000-000000000002', 'gs://panaderia-fotos', 'read', 'Ver las fotos') $$, 'asking again for less');
select is((select needs from public.google_resources where resource = 'gs://panaderia-fotos'), 'write', '... takes nothing away from what an owner said');
select throws_ok($$ select public.declare_google_resource('20000000-0000-0000-0000-000000000003', 'panaderia-datos.web', 'read', 'x') $$, '42501', null, 'never for one without Google Cloud');
select throws_ok($$ select public.declare_google_resource('20000000-0000-0000-0000-000000000002', 'panaderia-datos.t' || g, 'read', 'x') from generate_series(1, 60) g $$, '54000', null, 'nor without end');

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select lives_ok($$ select public.remove_google_resource((select id from public.google_resources where resource = 'gs://panaderia-fotos')) $$, 'an owner removes one');

select * from finish();
rollback;
