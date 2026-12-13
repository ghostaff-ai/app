-- «Pendiente de ti» (agent-pings.md, slice 2): a decision with one button. A member marks it done or answers in
-- words; another organisation's member neither sees nor answers it; it never carries options, stakes or a rule.
begin;
select plan(7);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'a@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'b@example.com');
insert into public.organizations (id, slug, name) values
  ('10000000-0000-0000-0000-000000000001', 'org-a', 'Org A'),
  ('10000000-0000-0000-0000-000000000002', 'org-b', 'Org B');
insert into public.memberships (org_id, user_id, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'Ana'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000b', 'Bea');
insert into public.decisions (id, org_id, record_id, source_path, area, kind, question, context, proposed_by, created_on, recommendation, to_do) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'rel-a', 'por-decidir/rel-a.yaml', 'producto', 'prueba-a-mano', '¿Pruebas la beta en tu móvil?', 'ctx', 'releaser', '2026-12-13', 'Hecho', true),
  ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'rel-b', 'por-decidir/rel-b.yaml', 'producto', 'pregunta', '¿Qué cambió en la build?', 'ctx', 'releaser', '2026-12-13', 'Hecho', true);

select throws_ok(
  $$ insert into public.decisions (org_id, record_id, source_path, area, kind, question, context, proposed_by, created_on, options, recommended_option, to_do)
     values ('10000000-0000-0000-0000-000000000001', 'rel-x', 'por-decidir/rel-x.yaml', 'p', 't', '¿?', 'c', 'r', '2026-12-13', '[{"id":"a","text":"A"},{"id":"b","text":"B"}]', 'a', true) $$,
  '23514', null, 'a to-do has no options');
select throws_ok(
  $$ insert into public.decisions (org_id, record_id, source_path, area, kind, question, context, proposed_by, created_on, high_stakes, to_do)
     values ('10000000-0000-0000-0000-000000000001', 'rel-y', 'por-decidir/rel-y.yaml', 'p', 't', '¿?', 'c', 'r', '2026-12-13', true, true) $$,
  '23514', null, 'a to-do hides no pick');

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select is((select count(*)::int from public.decisions where to_do), 0, 'another organisation sees none');
select throws_ok(
  $$ select public.answer_decision('20000000-0000-0000-0000-000000000001', 'ok') $$,
  'P0002', 'decision not found', 'another organisation cannot mark it done');

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select is((select count(*)::int from public.decisions where to_do), 2, 'a member sees them');
select is(
  (select array[answer, answered_by_name] from public.answer_decision('20000000-0000-0000-0000-000000000001', 'ok')),
  array['ok', 'Ana'], 'done is an ok');
select is(
  (select array[answer, answer_note] from public.answer_decision('20000000-0000-0000-0000-000000000002', 'nota', note => 'Nada, solo textos')),
  array['nota', 'Nada, solo textos'], 'an open question is answered in words');

select * from finish();
rollback;
