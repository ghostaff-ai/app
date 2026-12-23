-- An agent's standing rules (20261223200000_agent_mandates.sql): only an owner signs one or ends it, only the closed
-- list fits, an answer that came from the record puts none in force, and another organisation sees nothing.
begin;
select plan(43);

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
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Desarrollo', 'base', 'producto', 'read'),
  ('30000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'Legal', 'base', 'legal', 'none');
insert into public.decisions (id, org_id, agent_id, record_id, source_path, area, kind, question, context, proposed_by, created_on)
select v.id::uuid, '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', v.r, 'por-decidir/' || v.r || '.yaml',
  'direccion', 'regla', '¿?', 'ctx', 'direccion', '2026-12-22'
from (values ('50000000-0000-0000-0000-000000000001', 'a'), ('50000000-0000-0000-0000-000000000002', 'b'),
  ('50000000-0000-0000-0000-000000000003', 'c'), ('50000000-0000-0000-0000-000000000004', 'd'), ('50000000-0000-0000-0000-000000000005', 'e')) v (id, r);
insert into public.agent_mandates (decision_id, org_id, agent_id, rule) values
  ('50000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'faults_with_test'),
  ('50000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'tests'),
  ('50000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', 'tests');
select throws_ok($$ insert into public.agent_mandates (decision_id, org_id, agent_id, rule) values
  ('50000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'spend_money') $$,
  '23514', null, 'a rule outside the closed list does not fit');
select throws_ok($$ insert into public.agent_mandates (decision_id, org_id, agent_id, rule) values
  ('50000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000001', 'tests') $$,
  '23503', null, 'nor one in another organisation than its agent''s');
select throws_ok($$ insert into public.agent_mandates (decision_id, org_id, agent_id, rule, brief) values
  ('50000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'tests', 'Haz esto') $$,
  '23514', null, 'it is a rule or a piece of work, never both');
-- The record's own answer: no person signed it in the app.
update public.decisions set answer = 'ok', answer_text = 'Escrito en el archivo', answer_source = 'record', answered_by_name = 'Ana', answered_at = now()
where id = '50000000-0000-0000-0000-000000000002';

select ok(not public.keep_agent_mandate('50000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000001', 'tests', null, null, null),
  'nothing is kept for a decision someone already answered');
select ok(public.keep_agent_mandate('50000000-0000-0000-0000-000000000005', '30000000-0000-0000-0000-000000000001', null, 'Ordena los avisos', 'agentes/desarrollo/README.md', 'Los avisos llegan repetidos'),
  'a piece of work is kept while its decision waits');
select is((select count(*)::int from public.asked_agent_work('10000000-0000-0000-0000-000000000001', now() - interval '60 days')), 1, '... and is one already asked');

set local role authenticated;

-- Beto, a member.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select throws_ok($$ select public.answer_decision('50000000-0000-0000-0000-000000000001', 'ok', null, 'Los fallos con prueba se arreglan sin preguntar') $$,
  '42501', 'only an owner signs an agent''s rule', 'a member does not sign an agent''s rule');
select throws_ok($$ select public.answer_decision('50000000-0000-0000-0000-000000000001', 'no') $$, '42501', null, '... nor refuses it');
select lives_ok($$ select public.answer_decision('50000000-0000-0000-0000-000000000003', 'ok', null, 'Otra regla') $$,
  'a rule that is no agent''s is still any member''s to sign');
select lives_ok($$ select public.answer_decision('50000000-0000-0000-0000-000000000005', 'ok', null, 'Lo que toca') $$, 'a piece of work is any member''s to approve');
select throws_ok($$ select public.keep_agent_mandate('50000000-0000-0000-0000-000000000003', '30000000-0000-0000-0000-000000000001', 'tests', null, null, null) $$,
  '42501', null, 'nobody keeps one from the app');
select is((select count(*)::int from public.agent_mandates), 3, 'a member reads the rules of the agents they see, and no other');
select throws_ok($$ insert into public.agent_mandates (decision_id, org_id, agent_id, rule) values
  ('50000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'tests') $$,
  '42501', null, 'nobody writes the table from the app');

select ok((select public.owner_signs(d) from public.decisions d where d.id = '50000000-0000-0000-0000-000000000001'), 'Beto is told an agent''s rule is an owner''s to answer');
select ok(not (select public.owner_signs(d) from public.decisions d where d.id = '50000000-0000-0000-0000-000000000003'), '... and that any other rule is theirs too');
select ok((select public.owner_signs(d) from public.decisions d where d.id = '50000000-0000-0000-0000-000000000004'), '... also when the rule is of an agent they may not see');
select ok(not (select public.owner_signs(d) from public.decisions d where d.id = '50000000-0000-0000-0000-000000000005'), '... and that a piece of work is anyone''s');

-- Ana, owner.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select is((select count(*)::int from public.agent_rules_in_force('10000000-0000-0000-0000-000000000001')), 0,
  'nothing signed in the app, nothing in force: not even what the record says is answered');
select throws_ok($$ select public.end_agent_rule('50000000-0000-0000-0000-000000000001') $$, '22023', 'this rule is not in force', 'nor anything to end');
select lives_ok($$ select public.answer_decision('50000000-0000-0000-0000-000000000001', 'ok', null, 'Los fallos con prueba se arreglan sin preguntar') $$, 'an owner signs it');
select results_eq($$ select rule, signed_text, signed_by_name from public.agent_rules_in_force('10000000-0000-0000-0000-000000000001') $$,
  $$ values ('faults_with_test', 'Los fallos con prueba se arreglan sin preguntar', 'Ana') $$, '... and it is in force, with the text they signed');

-- Beto again.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select is((select count(*)::int from public.agent_rules_in_force('10000000-0000-0000-0000-000000000001')), 1, 'a member reads it');
select throws_ok($$ select public.end_agent_rule('50000000-0000-0000-0000-000000000001') $$, '42501', null, '... and does not end it');

-- Carla, owner of another organisation.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select is((select count(*)::int from public.agent_mandates) + (select count(*)::int from public.agent_rules_in_force('10000000-0000-0000-0000-000000000001')),
  0, 'another organisation reads nothing');
select throws_ok($$ select public.end_agent_rule('50000000-0000-0000-0000-000000000001') $$, '42501', null, '... ends nothing');
select throws_ok($$ select public.answer_decision('50000000-0000-0000-0000-000000000001', 'no') $$, 'P0002', null, '... and answers nothing');

-- Ana ends it.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select lives_ok($$ select public.end_agent_rule('50000000-0000-0000-0000-000000000001') $$, 'an owner ends it');
select is((select count(*)::int from public.agent_rules_in_force('10000000-0000-0000-0000-000000000001')), 0, '... and it is no longer in force');
reset role;
select is((select ended_by from public.agent_mandates where decision_id = '50000000-0000-0000-0000-000000000001'),
  '00000000-0000-0000-0000-00000000000a'::uuid, '... with who ended it');

-- The piece of work Beto approved.
select is((select count(*)::int from public.approved_agent_work()), 0, 'where the organisation does not have this, approved work starts nothing');
update public.organizations set runs_between_answers = true where id = '10000000-0000-0000-0000-000000000001';
select is((select count(*)::int from public.approved_agent_work()), 0, 'while the yes can be taken back, neither');
update public.decisions set written_back_at = now() where id = '50000000-0000-0000-0000-000000000005';
select results_eq($$ select agent_id, brief, approved_by from public.approved_agent_work() $$,
  $$ values ('30000000-0000-0000-0000-000000000001'::uuid, 'Ordena los avisos', '00000000-0000-0000-0000-00000000000b'::uuid) $$, 'then it starts, as who said yes');
select is((select count(*)::int from public.asked_agent_work('10000000-0000-0000-0000-000000000001', now() - interval '60 days')), 1, 'it is not asked again');
select is((select count(*)::int from public.asked_agent_work('10000000-0000-0000-0000-000000000001', now() + interval '1 day')), 0, '... until its answer is old');
update public.agent_mandates set started_at = now() where decision_id = '50000000-0000-0000-0000-000000000005';
select is((select count(*)::int from public.approved_agent_work()), 0, '... and it starts once');
update public.agent_mandates set started_at = now() - interval '11 minutes' where decision_id = '50000000-0000-0000-0000-000000000005';
select is((select count(*)::int from public.approved_agent_work()), 1, '... unless the engine stopped before it left a run');
select ok(public.claim_agent_work('50000000-0000-0000-0000-000000000005') and not public.claim_agent_work('50000000-0000-0000-0000-000000000005'), '... then one tick takes it again');
update public.agent_mandates set started_at = now() - interval '11 minutes' where decision_id = '50000000-0000-0000-0000-000000000005';
insert into public.agent_runs (org_id, agent_id, state, origin, brief, started_at) values
  ('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'failed', 'person', 'Ordena los avisos', now() - interval '11 minutes');
select is((select count(*)::int from public.approved_agent_work()), 0, '... and with its run, however it ended, never');
update public.decisions set answered_at = now() - interval '15 days' where id = '50000000-0000-0000-0000-000000000005';
select is((select count(*)::int from public.asked_agent_work('10000000-0000-0000-0000-000000000001', now() - interval '60 days')), 1, 'what was started is not asked again');
update public.agent_mandates set started_at = null where decision_id = '50000000-0000-0000-0000-000000000005';
select is((select count(*)::int from public.asked_agent_work('10000000-0000-0000-0000-000000000001', now() - interval '60 days')), 0, 'what nobody could start in two weeks may be');
update public.decisions set answered_at = now() where id = '50000000-0000-0000-0000-000000000005';
update public.decisions set answer = 'no' where id = '50000000-0000-0000-0000-000000000005';
select is((select count(*)::int from public.approved_agent_work()), 0, 'nor when the record says no');
set local role authenticated;
select throws_ok($$ select * from public.approved_agent_work() $$, '42501', null, 'nobody reads what is to start from the app');
select throws_ok($$ select * from public.asked_agent_work('10000000-0000-0000-0000-000000000001', now()) $$, '42501', null, '... nor what was asked');
reset role;

select * from finish();
rollback;
