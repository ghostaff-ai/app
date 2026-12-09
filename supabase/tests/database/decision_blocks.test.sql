-- What an agent draws on a decision is a list, read with the decision by its organisation's
-- members only (empresa-equipo-decision.md, decision 10).
begin;
select plan(4);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'a@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'b@example.com');
insert into public.organizations (id, slug, name) values
  ('10000000-0000-0000-0000-000000000001', 'org-a', 'Org A'),
  ('10000000-0000-0000-0000-000000000002', 'org-b', 'Org B');
insert into public.memberships (org_id, user_id, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'Ana'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000b', 'Bea');
insert into public.decisions (id, org_id, record_id, source_path, area, kind, question, context, proposed_by, created_on, blocks) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'finanzas-pan', 'por-decidir/finanzas-pan.yaml', 'finanzas', 'precio', '¿Subimos el pan?', 'ctx', 'finanzas', '2026-12-09',
   '[{"kind":"bars","title":"El barrio","unit":"€","bars":[{"label":"Horno Real","value":4.6,"marked":false},{"label":"Tú","value":4.2,"marked":true}]}]');

select throws_ok(
  $$ update public.decisions set blocks = '{"kind":"bars"}' where id = '20000000-0000-0000-0000-000000000001' $$,
  '23514', null, 'blocks are a list');

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select is(
  (select blocks->0->>'title' from public.decisions where id = '20000000-0000-0000-0000-000000000001'),
  'El barrio', 'a member reads what the agent drew');
-- No write policy on decisions: the update changes nothing (or is refused outright).
do $$ begin
  update public.decisions set blocks = '[]' where id = '20000000-0000-0000-0000-000000000001';
exception when insufficient_privilege then null;
end $$;
select is(
  (select blocks->0->>'title' from public.decisions where id = '20000000-0000-0000-0000-000000000001'),
  'El barrio', 'a member cannot draw on it: only the sync writes decisions');

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select is(
  (select count(*)::int from public.decisions where id = '20000000-0000-0000-0000-000000000001'),
  0, 'another organisation''s member sees neither the decision nor its blocks');

select * from finish();
rollback;
