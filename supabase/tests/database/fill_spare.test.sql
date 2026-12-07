-- Only an organisation's owners choose whether one of its agents takes extra runs from spare
-- subscription use, through set_agent_fills_spare (invariant 1; rule 6).
begin;
select plan(9);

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

insert into public.agents (id, org_id, name, ghost, department) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Redes', 'redes', 'marketing'),
  ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002', 'Finanzas', 'finanzas', 'finanzas');

select is((select fills_spare from public.agents where id = '20000000-0000-0000-0000-000000000001'), false, 'a new agent takes no extra runs');
select lives_ok(
  $$ insert into public.agent_runs (org_id, agent_id, origin) values
     ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'fill') $$,
  'a run from spare use is a run of its own origin');

set local role authenticated;

-- Ana, owner of the bakery.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select lives_ok($$ select public.set_agent_fills_spare('20000000-0000-0000-0000-000000000001', true) $$, 'an owner turns it on');
select is((select fills_spare from public.agents where id = '20000000-0000-0000-0000-000000000001'), true, '... and the agent has it');
select throws_ok($$ select public.set_agent_fills_spare('20000000-0000-0000-0000-000000000001', null) $$, '22023', null, 'on or off, nothing else');
select throws_ok(
  $$ select public.set_agent_fills_spare('20000000-0000-0000-0000-000000000002', true) $$,
  '42501', null, 'an owner cannot touch another organisation''s agent');

-- Bea, a member of the bakery.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select throws_ok(
  $$ select public.set_agent_fills_spare('20000000-0000-0000-0000-000000000001', false) $$,
  '42501', null, 'a member cannot');
select throws_ok($$ update public.agents set fills_spare = false $$, '42501', null, 'nobody writes the table directly');
select is((select fills_spare from public.agents where id = '20000000-0000-0000-0000-000000000001'), true, '... so it stays on');

select * from finish();
rollback;
