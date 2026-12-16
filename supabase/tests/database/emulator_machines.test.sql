-- The emulators' machines are the engine's alone: no member, owner or not, reads, takes or changes one from the app;
-- and a machine is given only to a running run of an agent that may have one, within its day.
begin;
select plan(15);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'carla@example.com');
insert into public.organizations (id, slug, name) values
  ('10000000-0000-0000-0000-000000000001', 'panaderia', 'Panadería'),
  ('10000000-0000-0000-0000-000000000002', 'taller', 'Taller');
insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000c', 'owner', 'Carla');
insert into public.agents (id, org_id, name, ghost, department, emulator) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Releaser', 'base', 'direccion', true),
  ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'Legal', 'base', 'direccion', false);
insert into public.agent_runs (id, org_id, agent_id, origin, state) values
  ('40000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'schedule', 'running'),
  ('40000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'schedule', 'done'),
  ('40000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', 'schedule', 'running');

select is((select emulator from public.agents where id = '20000000-0000-0000-0000-000000000002'), false, 'no agent has one by default');

select is((public.take_emulator('40000000-0000-0000-0000-000000000001', 10800, 21600)).max_seconds, 10800, 'a running run of an agent that may have one gets it');
select is((select org_id from public.emulator_machines), '10000000-0000-0000-0000-000000000001'::uuid, '... kept under the run''s own organisation');
select throws_ok($$ select public.take_emulator('40000000-0000-0000-0000-000000000001', 10800, 21600) $$, '23505', 'emulator_taken', 'one at a time per run');
select throws_ok($$ select public.take_emulator('40000000-0000-0000-0000-000000000002', 10800, 21600) $$, '42501', 'emulator_not_allowed', 'a run that is over gets none');
select throws_ok($$ select public.take_emulator('40000000-0000-0000-0000-000000000003', 10800, 21600) $$, '42501', 'emulator_not_allowed', 'nor an agent that may not have one');

-- now() stands still in a transaction, so each case says how much of today one machine has used, as day_seconds sees it.
update public.emulator_machines set ended_at = now(), created_at = now() - interval '1 minute', max_seconds = 60;
select is((public.take_emulator('40000000-0000-0000-0000-000000000001', 10800, 1860)).max_seconds,
  case when now() - interval '1 minute' >= date_trunc('day', now() at time zone 'Europe/Madrid') at time zone 'Europe/Madrid' then 1800 else 1860 - extract(epoch from now() - date_trunc('day', now() at time zone 'Europe/Madrid') at time zone 'Europe/Madrid')::integer end,
  'the next lives only as long as its agent has left today');
delete from public.emulator_machines where ended_at is null;
select throws_ok($$ select public.take_emulator('40000000-0000-0000-0000-000000000001', 10800, 599) $$, '53400', 'emulator_day_spent', 'an agent with under ten minutes left gets none');

-- Yesterday's does not count.
update public.emulator_machines set created_at = now() - interval '3 days', ended_at = now() - interval '2 days', max_seconds = 10800;
select is((public.take_emulator('40000000-0000-0000-0000-000000000001', 10800, 10800)).max_seconds, 10800, 'another day''s use does not count');

-- One from an hour before midnight that Google let live an hour and a half, and nobody saw gone: today, half an hour.
delete from public.emulator_machines;
insert into public.emulator_machines (org_id, agent_id, run_id, max_seconds, created_at)
  select org_id, agent_id, id, 5400, date_trunc('day', now() at time zone 'Europe/Madrid') at time zone 'Europe/Madrid' - interval '1 hour'
  from public.agent_runs where id = '40000000-0000-0000-0000-000000000002';
select is((public.take_emulator('40000000-0000-0000-0000-000000000001', 10800, 10800)).max_seconds,
  10800 - least(1800, extract(epoch from now() - date_trunc('day', now() at time zone 'Europe/Madrid') at time zone 'Europe/Madrid'))::integer,
  'one not seen gone counts from midnight until the time Google gave it');

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select throws_ok($$ select * from public.emulator_machines $$, '42501', null, 'an owner does not read them from the app');
select throws_ok($$ update public.emulator_machines set ended_at = now() $$, '42501', null, '... nor change one');
select throws_ok($$ select public.take_emulator('40000000-0000-0000-0000-000000000001', 10800, 21600) $$, '42501', null, '... nor take one');
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select throws_ok($$ select * from public.emulator_machines $$, '42501', null, 'another organisation''s owner does not read them');
select throws_ok($$ select public.take_emulator('40000000-0000-0000-0000-000000000001', 10800, 21600) $$, '42501', null, '... nor take one for a run of it');

select * from finish();
rollback;
