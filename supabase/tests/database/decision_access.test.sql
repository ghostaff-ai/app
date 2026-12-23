-- Who may not see an agent does not see its decisions, nor answers, asks about or puts them aside, and is not counted
-- or asked them (20261223890000_decision_access.sql).
begin;
select plan(33);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'beto@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'carla@example.com'),
  ('00000000-0000-0000-0000-00000000000d', 'dani@example.com');
insert into public.organizations (id, slug, name, runs_between_answers) values
  ('10000000-0000-0000-0000-000000000001', 'panaderia', 'Panadería', true),
  ('10000000-0000-0000-0000-000000000002', 'taller', 'Taller', true);
insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'member', 'Beto'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000c', 'member', 'Carla'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000d', 'owner', 'Dani');
insert into public.device_tokens (token, user_id, platform, bundle_id, time_zone)
  select 't-' || u.id, u.id, 'android', 'x', 'UTC' from auth.users u;
insert into public.agents (id, org_id, name, ghost, department, member_default) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Redes', 'base', 'marketing', 'read'),
  ('30000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'Nóminas', 'base', 'finanzas', 'none');
-- Carla is let in; Beto is not.
insert into public.agent_access (org_id, agent_id, user_id, level) values
  ('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000c', 'talk');
insert into public.decisions (id, org_id, agent_id, record_id, source_path, area, kind, question, context, proposed_by, created_on, due_on)
select v.id::uuid, '10000000-0000-0000-0000-000000000001', v.agent::uuid, v.r, 'por-decidir/' || v.r || '.yaml', 'x', 'precio', '¿?', 'ctx', 'x', current_date, current_date + 30
from (values ('50000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'redes'),
  ('50000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000002', 'nominas'),
  ('50000000-0000-0000-0000-000000000003', null, 'sin-agente'),
  ('50000000-0000-0000-0000-000000000004', '30000000-0000-0000-0000-000000000002', 'nominas-2')) v (id, agent, r);

/** What a person sees, by record name. */
create function pg_temp.seen() returns text language sql as $$ select coalesce(string_agg(record_id, ' ' order by record_id), '') from public.decisions; $$;

-- Their files in the record's copy, one nobody has read into a decision yet, and the folder's README.
insert into public.record_files (org_id, path, content, sha, size)
select '10000000-0000-0000-0000-000000000001', p, 'x', p, 1
from unnest(array['por-decidir/redes.yaml', 'por-decidir/nominas.yaml', 'por-decidir/nominas-2.yml', 'por-decidir/sin-leer.yaml', 'por-decidir/README.md', 'marca/voz.yaml']) p;
create function pg_temp.files() returns text language sql as $$ select coalesce(string_agg(path, ' ' order by path), '') from public.record_files; $$;
/** Where the set the policies use and the rule the functions ask differ, for one person. */
create function pg_temp.differ(person uuid) returns integer language plpgsql as $$
declare n integer;
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', person)::text, true);
  select count(*) into n from public.decisions d
  where public.sees_decision(d, person) <> exists (select 1 from public.readable_decisions() r where r.id = d.id);
  return n;
end; $$;
select is((select sum(pg_temp.differ(u.id))::int from auth.users u), 0, 'the policies and the functions follow the same rule');

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select is(pg_temp.files(), 'marca/voz.yaml por-decidir/README.md por-decidir/redes.yaml', 'Beto reads no file of a decision he does not see');
select is(pg_temp.seen(), 'redes sin-agente', 'Beto sees the decisions of the agents he sees, and those of none');
select throws_ok($$ select public.answer_decision('50000000-0000-0000-0000-000000000002', 'ok') $$, 'P0002', null, 'he does not answer another''s');
select throws_ok($$ select public.snooze_decision('50000000-0000-0000-0000-000000000002', now() + interval '1 day') $$, 'P0002', null, '... nor puts it aside');
select throws_ok($$ select public.ask_about_decision('50000000-0000-0000-0000-000000000002', '¿Y esto?') $$, 'P0002', null, '... nor asks about it, and learns nothing of it');
select throws_ok($$ select public.sees_decision(d, '00000000-0000-0000-0000-00000000000a') from public.decisions d $$, '42501', null, 'nor asks what another person sees');
select lives_ok($$ select public.answer_decision('50000000-0000-0000-0000-000000000001', 'ok') $$, 'who only reads an agent still answers its decisions');

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select is(pg_temp.seen(), 'nominas nominas-2 redes sin-agente', 'Carla, let in, sees them all');
select lives_ok($$ select public.answer_decision('50000000-0000-0000-0000-000000000002', 'ok', 'Con cuidado') $$, '... and answers');
reset role;
update public.agent_access set level = 'none' where user_id = '00000000-0000-0000-0000-00000000000c';
set local role authenticated;
select throws_ok($$ select public.unanswer_decision('50000000-0000-0000-0000-000000000002') $$, 'P0002', null, 'let out again, not even her own answer is hers to take back');
select is(pg_temp.seen(), 'redes sin-agente', '... nor to see');
reset role;
update public.agent_access set level = 'talk' where user_id = '00000000-0000-0000-0000-00000000000c';

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select is(pg_temp.seen(), 'nominas nominas-2 redes sin-agente', 'an owner sees every one');
select is((select count(*)::int from public.record_files), 6, '... and every file');
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000d", "role": "authenticated"}';
select is(pg_temp.seen(), '', 'another organisation, none');
select throws_ok($$ select public.answer_decision('50000000-0000-0000-0000-000000000003', 'ok') $$, 'P0002', null, '... and answers none');
reset role;
set local request.jwt.claims = '';

-- What each is asked and told.
select public.hold_questions();
select is((select count(*)::int from public.asked_questions where user_id = '00000000-0000-0000-0000-00000000000b' and decision_id = '50000000-0000-0000-0000-000000000004'), 0, 'Beto is not asked it');
select is((select count(*)::int from public.asked_questions where user_id = '00000000-0000-0000-0000-00000000000c' and decision_id = '50000000-0000-0000-0000-000000000004'), 1, '... Carla is');
insert into public.decisions (org_id, agent_id, record_id, source_path, area, kind, question, context, proposed_by, created_on)
select '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', 'n' || n, 'por-decidir/n' || n || '.yaml', 'x', 'precio', '¿?', 'ctx', 'x', current_date from generate_series(1, 7) n;
select is((select count(*)::int from public.decision_snoozes where user_id = '00000000-0000-0000-0000-00000000000b'), 0, 'nor is it held for him, which would tell him how many there are');
update public.decision_snoozes set until = now() - interval '1 minute';
select results_eq($$ select user_id, waiting from public.daily_push_candidates() where org_id = '10000000-0000-0000-0000-000000000001' order by user_id $$,
  $$ values ('00000000-0000-0000-0000-00000000000a'::uuid, 9), ('00000000-0000-0000-0000-00000000000b'::uuid, 1), ('00000000-0000-0000-0000-00000000000c'::uuid, 9) $$,
  'the daily summary counts what each may see');

-- Its answers, and once the agent is gone.
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select is((select count(*)::int from public.answers), 1, 'Beto reads the answer to Redes only');
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select lives_ok($$ select public.delete_agent('30000000-0000-0000-0000-000000000002') $$, 'Ana removes the agent');
select ok((select count(*) from public.decisions where record_id like 'nominas%') = 2 and (select count(*) from public.answers) = 2, '... and keeps its decisions and their answers');
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select is(pg_temp.seen(), 'redes sin-agente', '... which do not become Beto''s');
select is((select count(*)::int from public.answers), 1, '... nor their answers');
reset role;
select is((select sum(pg_temp.differ(u.id))::int from auth.users u), 0, 'the two still follow the same rule');
-- One of them falls due: only who sees it is told.
update public.decisions set due_on = null where record_id <> 'nominas-2';
update public.decisions set due_on = current_date where record_id = 'nominas-2';
delete from public.push_outbox;
delete from public.decision_snoozes;
select public.queue_due_decisions();
select results_eq($$ select user_id from public.push_outbox where collapse_id like 'due:%' $$,
  $$ values ('00000000-0000-0000-0000-00000000000a'::uuid) $$, 'due, it is told to the owner only');
-- An agent open to everyone takes it up again.
insert into public.agents (id, org_id, name, ghost, department, member_default) values
  ('30000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', 'Nóminas', 'base', 'finanzas', 'talk');
update public.decisions set agent_id = '30000000-0000-0000-0000-000000000003' where record_id = 'nominas-2';
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select is(pg_temp.seen(), 'nominas-2 redes sin-agente', 'taken up by an agent he sees, he sees it');
reset role;
select is((select sum(pg_temp.differ(u.id))::int from auth.users u), 0, '... by both');
update public.decisions set agent_id = null where record_id = 'nominas-2';
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select lives_ok($$ select public.delete_agent('30000000-0000-0000-0000-000000000001') $$, 'one everybody saw is removed');
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select is(pg_temp.seen(), 'redes sin-agente', '... and its decisions are still everybody''s');
reset role;

-- A rule only an owner signs takes no place of a member's day.
insert into public.agents (id, org_id, name, ghost, department, member_default) values
  ('30000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000001', 'Ventas', 'base', 'finanzas', 'talk');
insert into public.decisions (id, org_id, agent_id, record_id, source_path, area, kind, question, context, proposed_by, created_on)
values ('50000000-0000-0000-0000-000000000009', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000004', 'regla', 'por-decidir/regla.yaml', 'x', 'regla', '¿?', 'ctx', 'x', current_date);
insert into public.agent_mandates (decision_id, org_id, agent_id, rule)
values ('50000000-0000-0000-0000-000000000009', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000004', 'tests');
select public.hold_questions();
select is((select beside_limit from public.asked_questions where decision_id = '50000000-0000-0000-0000-000000000009' and user_id = '00000000-0000-0000-0000-00000000000b'), true, 'a rule only an owner signs takes no place of a member''s day');
select isnt((select beside_limit from public.asked_questions where decision_id = '50000000-0000-0000-0000-000000000009' and user_id = '00000000-0000-0000-0000-00000000000a'), true, '... as it may of an owner''s');

select * from finish();
rollback;
