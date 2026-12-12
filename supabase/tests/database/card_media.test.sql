-- A decision's videos and its longer explanation are read with it, by its organisation's members only; what an
-- agent has to fix in its decisions is the engine's alone (docs/plans/ongoing/card-media.md).
begin;
select plan(7);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'a@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'b@example.com');
insert into public.organizations (id, slug, name) values
  ('10000000-0000-0000-0000-000000000001', 'org-a', 'Org A'),
  ('10000000-0000-0000-0000-000000000002', 'org-b', 'Org B');
insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000b', 'owner', 'Bea');
insert into public.agents (id, org_id, name, ghost, department, slug) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Redes', 'base', 'marketing', 'redes');
insert into public.decisions (id, org_id, record_id, source_path, area, kind, question, context, proposed_by, created_on, media, detail) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'redes-video', 'por-decidir/redes-video.yaml', 'redes', 'video', '¿Sale?', 'ctx', 'otra cosa', '2026-12-12',
   '[{"kind":"video","url":"gs://org-a/v.mp4"}]', 'Lo largo');
insert into public.decision_problems (org_id, record_id, agent_id, reason) values
  ('10000000-0000-0000-0000-000000000001', 'redes-video', '30000000-0000-0000-0000-000000000001', 'la pregunta es larga');

select throws_ok(
  $$ update public.decisions set media = '{}' where id = '20000000-0000-0000-0000-000000000001' $$,
  '23514', null, 'media are a list');
select throws_ok(
  $$ insert into public.decision_problems values ('10000000-0000-0000-0000-000000000002', 'x', '30000000-0000-0000-0000-000000000001', 'r') $$,
  '23503', null, 'a problem is always of an agent of its organisation');

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select is(
  (select media->0->>'url' || ' ' || detail from public.decisions where id = '20000000-0000-0000-0000-000000000001'),
  'gs://org-a/v.mp4 Lo largo', 'a member reads both');
select throws_ok($$ select * from public.decision_problems $$, '42501', null, 'not even an owner reads what the agent has to fix');
select throws_ok($$ delete from public.decision_problems $$, '42501', null, '... nor changes it');

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select is(
  (select count(*)::int from public.decisions where id = '20000000-0000-0000-0000-000000000001'),
  0, 'another organisation''s member sees neither');
select throws_ok($$ select * from public.decision_problems $$, '42501', null, '... nor the problems');

select * from finish();
rollback;
