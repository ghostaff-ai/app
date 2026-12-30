-- An agent's panel of each day (20261230300000_agent_photo_days.sql): whoever may see the agent reads it, nobody else
-- does, another organisation never does, and only the engine writes it.
begin;
select plan(8);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'beto@example.com');
insert into public.organizations (id, slug, name) values
  ('10000000-0000-0000-0000-000000000001', 'panaderia', 'Panadería'),
  ('10000000-0000-0000-0000-000000000002', 'taller', 'Taller');
insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'member', 'Beto');
insert into public.agents (id, org_id, name, ghost, department) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Cuentas', 'finanzas', 'finanzas'),
  ('30000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'Legal', 'base', 'legal'),
  ('30000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000002', 'Redes', 'redes', 'marketing');
insert into public.agent_access (org_id, agent_id, user_id, level) values
  ('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000b', 'none');

insert into public.agent_photo_days (agent_id, org_id, day, sha) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '2026-12-29', 'a'),
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '2026-12-30', 'b'),
  ('30000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', '2026-12-30', 'c'),
  ('30000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000002', '2026-12-30', 'd');

select throws_ok(
  $$ insert into public.agent_photo_days (agent_id, org_id, day, sha) values ('30000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', '2026-12-28', 'x') $$,
  '23503', null, 'a day is always in its agent''s organisation');
select throws_ok(
  $$ update public.agent_photo_days set blocks = (select jsonb_agg(x) from generate_series(1, 13) x) $$,
  '23514', null, 'at most twelve blocks a day');

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select is(
  (select array_agg(sha order by day) from public.agent_photo_days), array['a', 'b'],
  'a member reads the days of each agent they may see, not of one they may not, nor another organisation''s');
select throws_ok($$ update public.agent_photo_days set sha = 'x' $$, '42501', null, '... and changes none');
select throws_ok(
  $$ insert into public.agent_photo_days (agent_id, org_id, day, sha) values ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '2026-12-28', 'x') $$,
  '42501', null, '... nor writes one');
select throws_ok($$ delete from public.agent_photo_days $$, '42501', null, '... nor deletes one');

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select is((select count(*)::int from public.agent_photo_days), 3, 'an owner reads every agent''s days of her organisation');

set local role anon;
select throws_ok($$ select 1 from public.agent_photo_days $$, '42501', null, 'nobody signed out reads any');

select * from finish();
rollback;
