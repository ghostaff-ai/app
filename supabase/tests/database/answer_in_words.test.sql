-- A decision answered with the person's own words (`nota`): the words are its note, it chooses no option and
-- signs no rule, it is kept in `answers` like any answer, and it never counts as a plain OK toward autonomy.
-- Another organisation's member cannot give one.
begin;
select plan(12);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'a@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'b@example.com');
insert into public.organizations (id, slug, name) values
  ('10000000-0000-0000-0000-000000000001', 'org-a', 'Org A'),
  ('10000000-0000-0000-0000-000000000002', 'org-b', 'Org B');
insert into public.memberships (org_id, user_id, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'Ana'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000b', 'Bea');
insert into public.agents (id, org_id, name, ghost, department) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Redes', 'redes', 'marketing');
insert into public.decisions (id, org_id, record_id, source_path, area, kind, question, context, proposed_by, created_on, options, recommended_option, agent_id) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'redes-a', 'por-decidir/redes-a.yaml', 'redes', 'titulo', '¿Lo cambio?', 'ctx', 'redes', '2026-12-13',
   '[]', null, '30000000-0000-0000-0000-000000000001'),
  ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'redes-b', 'por-decidir/redes-b.yaml', 'redes', 'cuando', '¿Cuándo?', 'ctx', 'redes', '2026-12-13',
   '[{"id":"lunes","text":"El lunes"},{"id":"viernes","text":"El viernes"}]', 'lunes', '30000000-0000-0000-0000-000000000001'),
  ('20000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', 'redes-c', 'por-decidir/redes-c.yaml', 'redes', 'regla', '¿Firmas?', 'ctx', 'redes', '2026-12-13',
   '[]', null, '30000000-0000-0000-0000-000000000001');

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';

select is(
  (select array[answer, answer_note, answer_option, answered_by_name]
   from public.answer_decision('20000000-0000-0000-0000-000000000001', 'nota', '  Sí, pero solo los lunes  ')),
  array['nota', 'Sí, pero solo los lunes', null, 'Ana'], 'words answer a decision: nota, the words its note');
select is(
  (select array[action, answer, note] from public.answers where decision_id = '20000000-0000-0000-0000-000000000001'),
  array['nota', 'nota', 'Sí, pero solo los lunes'], 'and they are kept in answers');
select is(
  (select answer from public.unanswer_decision('20000000-0000-0000-0000-000000000001')),
  null, 'who gave them can take them back, like any answer');
select throws_ok(
  $$ select public.answer_decision('20000000-0000-0000-0000-000000000001', 'nota', '   ') $$,
  '22023', 'an answer in words carries them', 'no words, no answer in words');
select throws_ok(
  $$ select public.answer_decision('20000000-0000-0000-0000-000000000002', 'nota', 'El martes', option_id => 'lunes') $$,
  '22023', 'an answer in words chooses no option', 'words choose no option');
select is(
  (select array[answer, answer_option] from public.answer_decision('20000000-0000-0000-0000-000000000002', 'nota', 'Mejor el martes')),
  array['nota', null], 'a decision with options takes words too');
select throws_ok(
  $$ select public.answer_decision('20000000-0000-0000-0000-000000000003', 'nota', 'Casi', 'Mi regla') $$,
  '22023', 'an answer in words signs no rule', 'words sign no rule');
select is(
  (select array[answer, answer_text] from public.answer_decision('20000000-0000-0000-0000-000000000003', 'nota', 'Cámbiala así')),
  array['nota', null], 'a rule takes words, unsigned');
select throws_ok(
  $$ select public.answer_decision('20000000-0000-0000-0000-000000000001', 'quizá', 'x') $$,
  '22023', 'answer must be ok, no or nota', 'nothing else is an answer');

select is(
  (select answer from public.answer_decision('20000000-0000-0000-0000-000000000001', 'ok')),
  'ok', 'a plain OK, to compare');

reset role;
select is(
  (select array_agg(kind order by kind) from public.autonomy_streaks('10000000-0000-0000-0000-000000000001', 1)),
  array['decision:titulo'], 'the plain OK earns its step; the answer in words is no plain OK');

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select throws_ok(
  $$ select public.answer_decision('20000000-0000-0000-0000-000000000001', 'nota', 'Desde fuera') $$,
  'P0002', 'decision not found', 'another organisation cannot answer in words');

select * from finish();
rollback;
