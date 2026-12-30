-- What a decision asks of the person (decision-card-colours.md): one of three, or nothing. Another organisation's member
-- doesn't see it, as with the rest of the decision, and nobody writes it from the app.
begin;
select plan(5);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'a@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'b@example.com');
insert into public.organizations (id, slug, name) values
  ('10000000-0000-0000-0000-000000000001', 'org-a', 'Org A'),
  ('10000000-0000-0000-0000-000000000002', 'org-b', 'Org B');
insert into public.memberships (org_id, user_id, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'Ana'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000b', 'Bea');
insert into public.decisions (id, org_id, record_id, source_path, area, kind, question, context, proposed_by, created_on, asks_for) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'fin-a', 'por-decidir/fin-a.yaml', 'finanzas', 'compra', '¿Compro la harina?', 'ctx', 'finanzas', '2026-12-30', 'money'),
  ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'fin-b', 'por-decidir/fin-b.yaml', 'finanzas', 'compra', '¿Cambio de molino?', 'ctx', 'finanzas', '2026-12-30', null);

select throws_ok(
  $$ insert into public.decisions (org_id, record_id, source_path, area, kind, question, context, proposed_by, created_on, asks_for)
     values ('10000000-0000-0000-0000-000000000001', 'x', 'por-decidir/x.yaml', 'p', 't', '¿?', 'c', 'r', '2026-12-30', 'permiso') $$,
  '23514', null, 'nothing else is stored');

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select is((select count(*)::int from public.decisions where asks_for = 'money'), 0, 'another organisation does not see it');

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select results_eq(
  $$ select record_id, asks_for from public.decisions order by record_id $$,
  $$ values ('fin-a', 'money'), ('fin-b', null) $$, 'a member reads it, and its absence');
update public.decisions set asks_for = 'course' where record_id = 'fin-a';
select is((select asks_for from public.decisions where record_id = 'fin-a'), 'money', 'a member does not change it');
select is(
  (select answer from public.answer_decision('20000000-0000-0000-0000-000000000001', 'ok')),
  'ok', 'it is answered like any other');

select * from finish();
rollback;
