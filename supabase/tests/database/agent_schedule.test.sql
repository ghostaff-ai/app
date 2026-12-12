-- An agent's own timetable (20261212950000_agent_schedule.sql): built from fields, never typed; only
-- its organisation's owners change it; only for an agent the tick starts on its own; and it counts
-- from now. The lines are the ones packages/shared/test/schedule.test.ts expects from scheduleCron.
begin;
select plan(24);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'bea@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'ola@example.com');

insert into public.organizations (id, slug, name) values
  ('10000000-0000-0000-0000-000000000001', 'panaderia', 'Panadería'),
  ('10000000-0000-0000-0000-000000000002', 'taller', 'Taller');

insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'member', 'Bea'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000c', 'owner', 'Ola');

insert into public.agents (id, org_id, name, ghost, department, member_default, runner, task, model, tools, max_turns, schedule, last_scheduled_at) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Desarrollo', 'base', 'producto', 'talk',
   'ghostaff', 'Programa.', 'claude-sonnet-4-5', '{Read}', 20, '0 2-5 * * *', '2026-01-01T00:00:00Z');
insert into public.agents (id, org_id, name, ghost, department, member_default) values
  ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'Redes', 'redes', 'marketing', 'talk');
insert into public.agents (id, org_id, name, ghost, department, member_default, is_main) values
  ('20000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', 'Dirección', 'secretaria', 'direccion', 'talk', true),
  ('20000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000002', 'Dirección', 'secretaria', 'direccion', 'talk', true);

-- The lines, as scheduleCron builds them.
select is(public.schedule_cron('days', '{1,2,3,4,5,6,7}', null, 9::smallint, 0::smallint, null, null), '0 9 * * *', 'every day is *');
select is(public.schedule_cron('days', '{5,1}', null, 8::smallint, 30::smallint, null, null), '30 8 * * 1,5', 'some weekdays, in order');
select is(public.schedule_cron('days', '{7,6}', null, 9::smallint, 0::smallint, null, null), '0 9 * * 0,6', 'Sunday is cron''s 0');
select is(public.schedule_cron('monthly', null, 2::smallint, 9::smallint, 30::smallint, null, null), '30 9 2 * *', 'one day a month');
select is(public.schedule_cron('hours', '{1,2,3,4,5}', null, 8::smallint, 0::smallint, 2::smallint, 20::smallint), '0 8-20/2 * * 1,2,3,4,5',
  'every 2 hours between 8 and 20 on weekdays');
select is(public.schedule_cron('hours', '{1,2,3,4,5,6,7}', null, 8::smallint, 0::smallint, 2::smallint, 21::smallint), '0 8-20/2 * * *',
  '... up to the last hour it really starts');
select is(public.schedule_cron('hours', '{1,2,3,4,5,6,7}', null, 2::smallint, 0::smallint, 1::smallint, 5::smallint), '0 2-5 * * *', 'every hour has no step');
select throws_ok($$ select public.schedule_cron('hours', '{1}', null, 9::smallint, 0::smallint, 4::smallint, 11::smallint) $$,
  '22023', null, 'never a timetable that starts only once between its two hours');
select throws_ok($$ select public.schedule_cron('monthly', null, 31::smallint, 9::smallint, 0::smallint, null, null) $$,
  '22023', null, 'never a day some month lacks');
select throws_ok($$ select public.schedule_cron('days', '{}', null, 9::smallint, 0::smallint, null, null) $$,
  '22023', null, 'never no day');
select throws_ok($$ select public.schedule_cron('weekly', '{1}', null, 9::smallint, 0::smallint, null, null) $$,
  '22023', null, 'never a shape it does not know');
select throws_ok($$ select public.schedule_cron('days', '{0,1}', null, 9::smallint, 0::smallint, null, null) $$,
  '22023', null, 'weekdays are 1 to 7, never cron''s 0');
select throws_ok($$ select public.schedule_cron('hours', '{1}', null, 0::smallint, 0::smallint, 13::smallint, 23::smallint) $$,
  '22023', null, 'every 12 hours at most');
select throws_ok($$ select public.schedule_cron('hours', '{1}', null, 9::smallint, 0::smallint, 2::smallint, 24::smallint) $$,
  '22023', null, 'never an hour past 23');

set local role authenticated;

-- Ana, owner of the bakery.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select is(public.set_agent_schedule('20000000-0000-0000-0000-000000000001', 'hours', '{1,2,3,4,5}', null, 8::smallint, 0::smallint, 2::smallint, 20::smallint),
  '0 8-20/2 * * 1,2,3,4,5', 'an owner sets an agent on our runner to work every 2 hours on weekdays');
select is((select schedule from public.agents where id = '20000000-0000-0000-0000-000000000001'), '0 8-20/2 * * 1,2,3,4,5', '... and the tick reads that line');
select ok((select last_scheduled_at > now() - interval '1 minute' from public.agents where id = '20000000-0000-0000-0000-000000000001'),
  '... counting from now, never for an hour already gone');
select is(public.set_agent_schedule('20000000-0000-0000-0000-000000000003', 'days', '{1}', null, 9::smallint, 0::smallint, null, null),
  '0 9 * * 1', 'the main agent has a timetable too');
select is(public.set_agent_schedule('20000000-0000-0000-0000-000000000003', null, null, null, null, null, null, null),
  null, 'no timetable: it works only when asked');
select throws_ok($$ select public.set_agent_schedule('20000000-0000-0000-0000-000000000002', 'days', '{1}', null, 9::smallint, 0::smallint, null, null) $$,
  '22023', null, 'a chat agent works on its own through routines, not a timetable');
select throws_ok($$ select public.set_agent_schedule('20000000-0000-0000-0000-000000000004', 'days', '{1}', null, 9::smallint, 0::smallint, null, null) $$,
  '42501', null, 'an owner cannot touch another organisation''s agent');
select throws_ok($$ select public.schedule_cron('days', '{1}', null, 9::smallint, 0::smallint, null, null) $$,
  '42501', null, 'nobody calls the line''s builder but the setting');

-- Bea, a member.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select throws_ok($$ select public.set_agent_schedule('20000000-0000-0000-0000-000000000001', 'days', '{1}', null, 9::smallint, 0::smallint, null, null) $$,
  '42501', null, 'a member cannot change it');
select throws_ok($$ update public.agents set schedule = '* * * * *' where id = '20000000-0000-0000-0000-000000000001' $$,
  '42501', null, '... nor write the line by hand');

select * from finish();
rollback;
