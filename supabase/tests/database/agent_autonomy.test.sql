-- How much an agent decides alone (20261212800000_agent_autonomy.sql, approvals-and-autonomy.md PR 2):
-- only an owner chooses, only for a kind that agent has, never for a rule; nothing chosen is nothing
-- stored; whoever sees the agent reads it, another organisation never does, and nobody writes the table.
begin;
select plan(25);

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
insert into public.agents (id, org_id, name, ghost, department, member_default) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Redes', 'redes', 'marketing', 'read'),
  ('30000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'Legal', 'base', 'legal', 'none');
insert into public.trays (id, org_id, agent_id, name, title, actions, sha) values
  ('40000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'piezas', 'Piezas',
   '[{"id":"si","label":"Que salga"},{"id":"no","label":"Que no salga"}]', 's1'),
  ('40000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', 'contratos', 'Contratos',
   '[{"id":"si","label":"Sí"},{"id":"no","label":"No"}]', 's2');
insert into public.decisions (org_id, agent_id, record_id, source_path, area, kind, question, context, proposed_by, created_on)
select '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', r, 'por-decidir/' || r || '.yaml', 'redes', k, '¿?', 'ctx', 'redes', '2026-12-12'
from (values ('a', 'abrir-serie'), ('b', 'abrir-serie'), ('c', 'regla')) v (r, k);

set local role authenticated;

-- Ana, owner.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select results_eq(
  $$ select kind, title, level from public.list_agent_autonomy('10000000-0000-0000-0000-000000000001') where agent_id = '30000000-0000-0000-0000-000000000001' $$,
  $$ values ('decision:abrir-serie', 'abrir-serie', null::text), ('tray:piezas', 'Piezas', null) $$,
  'an agent''s kinds are its trays and its classes of decision, once each and never a rule; nobody chose a level');
select is((select count(*)::int from public.agent_autonomy), 0, '... and nothing is stored');
select lives_ok($$ select public.set_agent_autonomy('30000000-0000-0000-0000-000000000001', 'tray:piezas', 'asks') $$, 'an owner chooses a level');
select lives_ok($$ select public.set_agent_autonomy('30000000-0000-0000-0000-000000000001', 'tray:piezas', 'veto') $$, '... and changes it');
select lives_ok($$ select public.set_agent_autonomy('30000000-0000-0000-0000-000000000002', 'tray:contratos', 'asks') $$, '... for another agent too');
select results_eq(
  $$ select org_id, level, set_by from public.agent_autonomy where agent_id = '30000000-0000-0000-0000-000000000001' $$,
  $$ values ('10000000-0000-0000-0000-000000000001'::uuid, 'veto', '00000000-0000-0000-0000-00000000000a'::uuid) $$, 'one row per kind, with who chose it');
select throws_ok($$ select public.set_agent_autonomy('30000000-0000-0000-0000-000000000001', 'tray:contratos', 'alone') $$,
  '22023', 'this agent has nothing of that kind', 'another agent''s tray is refused');
select throws_ok($$ select public.set_agent_autonomy('30000000-0000-0000-0000-000000000001', 'decision:regla', 'alone') $$,
  '22023', 'this agent has nothing of that kind', 'a rule is always a person''s to sign');
select throws_ok($$ select public.set_agent_autonomy('30000000-0000-0000-0000-000000000001', null, 'alone') $$, '22023', null, 'a kind is required');
select throws_ok($$ select public.set_agent_autonomy('30000000-0000-0000-0000-000000000001', 'tray:piezas', 'todo') $$,
  '22023', 'level must be asks, veto or alone', 'only the three levels');
select throws_ok($$ insert into public.agent_autonomy (org_id, agent_id, kind, level) values
  ('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'decision:abrir-serie', 'alone') $$,
  '42501', null, 'not even an owner writes the table');
select throws_ok($$ select public.agent_kinds('30000000-0000-0000-0000-000000000001') $$, '42501', null, 'nor asks for an agent''s kinds past who may see it');

-- Beto, a member who sees Redes and not Legal.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select results_eq($$ select kind, level from public.agent_autonomy $$, $$ values ('tray:piezas', 'veto') $$, 'a member reads the levels of the agents they see');
select is((select count(*)::int from public.list_agent_autonomy('10000000-0000-0000-0000-000000000001') where agent_id = '30000000-0000-0000-0000-000000000002'),
  0, '... and no kind of one hidden from them');
select throws_ok($$ select public.set_agent_autonomy('30000000-0000-0000-0000-000000000001', 'tray:piezas', 'alone') $$, '42501', null, 'a member cannot choose');
select throws_ok($$ select public.set_agent_autonomy('30000000-0000-0000-0000-000000000001', 'tray:piezas', null) $$, '42501', null, '... nor take the choice back');

-- Carla, owner of another organisation.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select is((select count(*)::int from public.agent_autonomy) + (select count(*)::int from public.list_agent_autonomy('10000000-0000-0000-0000-000000000001')),
  0, 'another organisation reads nothing');
select throws_ok($$ select public.set_agent_autonomy('30000000-0000-0000-0000-000000000001', 'tray:piezas', 'alone') $$, '42501', null, '... and chooses nothing');

set local role anon;
select throws_ok($$ select public.set_agent_autonomy('30000000-0000-0000-0000-000000000001', 'tray:piezas', 'alone') $$, '42501', null, 'anon is refused');

-- A tray leaves the record: a 'veto' goes with it, and nobody has chosen when one of that name comes back.
reset role;
delete from public.trays where name in ('piezas', 'contratos');
select results_eq($$ select kind, level from public.agent_autonomy $$, $$ values ('tray:contratos', 'asks') $$,
  'a level that lets an agent act goes with its tray; an «asks» stays');
insert into public.trays (org_id, agent_id, name, title, actions, sha) values
  ('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'piezas', 'Piezas',
   '[{"id":"si","label":"Sí"},{"id":"no","label":"No"}]', 's3');
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select results_eq(
  $$ select kind, title, level, current from public.list_agent_autonomy('10000000-0000-0000-0000-000000000001') where kind like 'tray:%' order by kind $$,
  $$ values ('tray:contratos', 'contratos', 'asks', false), ('tray:piezas', 'Piezas', null, true) $$,
  'a tray that comes back starts with nobody''s choice, and an «asks» without its tray shows as gone');
select throws_ok($$ select public.set_agent_autonomy('30000000-0000-0000-0000-000000000002', 'tray:contratos', 'veto') $$,
  '22023', 'this agent has nothing of that kind', 'a kind that is gone takes no new level');
select lives_ok($$ select public.set_agent_autonomy('30000000-0000-0000-0000-000000000002', 'tray:contratos', null) $$, 'an owner takes the choice back');
select is((select count(*)::int from public.agent_autonomy), 0, '... and nothing is stored');

select throws_ok($$ truncate public.agent_autonomy $$, '42501', null, 'nobody empties the table');

select * from finish();
rollback;
