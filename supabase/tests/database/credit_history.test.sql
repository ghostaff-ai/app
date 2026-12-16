-- What became of each Claude subscription's week is kept, and only its organisation reads it (invariant 1).
begin;
select plan(12);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'carla@example.com');
insert into public.organizations (id, slug, name) values
  ('10000000-0000-0000-0000-000000000001', 'panaderia', 'Panadería'),
  ('10000000-0000-0000-0000-000000000002', 'taller', 'Taller');
insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000c', 'owner', 'Carla');
insert into public.agents (id, org_id, name, ghost, department) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Redes', 'redes', 'marketing');
insert into public.connections (id, org_id, provider, kind, method, hint, connected_by_name) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'claude', 'ai', 'subscription', 'ana@x', 'Ana');

create function pg_temp.reads(used numeric, resets text, at text) returns void language sql as $$
  update public.connections set limits = jsonb_build_object('read_at', at, 'seven_day', jsonb_build_object('utilization', used, 'resets_at', resets))
  where id = '30000000-0000-0000-0000-000000000001'
$$;
select pg_temp.reads(0.4, '2026-12-13T07:00:00.000Z', '2026-12-12T07:00:00.000Z');
select pg_temp.reads(0.59, '2026-12-13T06:59:59.000Z', '2026-12-13T04:00:00.000Z');
select pg_temp.reads(0.02, '2026-12-20T07:00:00.000Z', '2026-12-13T09:00:00.000Z');
select is((select count(*) from public.ai_limit_readings), 3::bigint, 'every reading is kept');

update public.connections set status = 'failing' where id = '30000000-0000-0000-0000-000000000001';
select is((select count(*) from public.ai_limit_readings), 3::bigint, 'a change that is no reading keeps none');
select lives_ok($$ update public.connections set limits = '{"five_hour": {"utilization": 0.1}, "read_at": "2026-12-13T10:00:00Z"}' $$, 'a reading without its week is taken');
select is((select count(*) from public.ai_limit_readings), 3::bigint, '... and not kept as a week''s');

select results_eq(
  $$ select resets_at, used from public.ai_credit_weeks('10000000-0000-0000-0000-000000000001', '2026-12-01') order by 1 $$,
  $$ values ('2026-12-13T07:00:00Z'::timestamptz, 0.59), ('2026-12-20T07:00:00Z'::timestamptz, 0.02) $$,
  'each week''s last reading, its reset known by the hour');

insert into public.agent_runs (org_id, agent_id, origin, state, noteworthy, pushed_work, pushed_code, decisions_opened) values
  ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'schedule', 'done', true, false, false, 0),
  ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'schedule', 'failed', true, false, false, 0),
  ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'fill', 'done', false, true, false, 0),
  ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'fill', 'done', false, true, true, 0),
  ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'fill', 'done', false, false, false, 1);
select results_eq(
  $$ select runs, useful, extra_runs, extra_useful from public.ai_run_outcomes('10000000-0000-0000-0000-000000000001', now() - interval '1 day') $$,
  $$ values (5::bigint, 3::bigint, 3::bigint, 2::bigint) $$,
  'a failed run, or a file in the record alone, left nothing');

insert into public.ai_usage (org_id, connection_id, agent_id, source, outcome, model, input_tokens, output_tokens) values
  ('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'run', 'ok', 'claude-opus-5-5', 10, 5),
  ('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'chat', 'ok', 'claude-opus-5-5', 1, 2);
select results_eq(
  $$ select model, input_tokens, output_tokens from public.ai_credit_spend('10000000-0000-0000-0000-000000000001', now() - interval '1 day') $$,
  $$ values ('claude-opus-5-5', 11::bigint, 7::bigint) $$,
  'what each agent used, by model');

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select is((select count(*) from public.ai_limit_readings), 3::bigint, 'a member reads their organisation''s');
select throws_ok($$ delete from public.ai_limit_readings $$, '42501', null, 'and changes none');
select throws_ok($$ select * from public.ai_credit_weeks('10000000-0000-0000-0000-000000000001', '2026-12-01') $$, '42501', null, 'the review''s functions are the engine''s');

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select is((select count(*) from public.ai_limit_readings), 0::bigint, 'another organisation''s member sees none');
select throws_ok(
  $$ insert into public.ai_limit_readings (connection_id, org_id, read_at, week_used, week_resets_at)
     values ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', now(), 1, now()) $$,
  '42501', null, '... nor writes one');

select * from finish();
rollback;
