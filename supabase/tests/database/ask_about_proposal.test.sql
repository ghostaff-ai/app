-- «Pregúntale» on a photo proposal (card-screen.md, PR 2): a member who may talk
-- to the agent writes to it, in its chat, with the proposal quoted; only about a
-- proposal it has now, never across organisations.
begin;
select plan(7);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'a@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'b@example.com');
insert into public.organizations (id, slug, name) values
  ('10000000-0000-0000-0000-000000000001', 'org-a', 'Org A'),
  ('10000000-0000-0000-0000-000000000002', 'org-b', 'Org B');
insert into public.memberships (org_id, user_id, display_name, role) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'Ana', 'owner'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000b', 'Bea', 'owner');
insert into public.agents (id, org_id, name, ghost, department) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Dirección', 'secretaria', 'direccion');
insert into public.agent_photos (agent_id, org_id, blocks, skipped, sha, updated_at, proposal) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '[]', '[]', 'x', now(),
   '{"title": "Proveedores", "why": "Ver quién ha contestado.", "block": {"kind": "list", "title": "Proveedores", "items": []}}');

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';

select is(
  (select parts->0 from public.ask_about_proposal('30000000-0000-0000-0000-000000000001', 'Proveedores', '¿Qué es esto?')),
  '{"type": "proposal_quote", "agentId": "30000000-0000-0000-0000-000000000001", "title": "Proveedores"}'::jsonb,
  'the message quotes the proposal first');
select is(
  (select parts->1->>'text' from public.ask_about_proposal('30000000-0000-0000-0000-000000000001', 'Proveedores', '  Y otra cosa  ')),
  'Y otra cosa', '... then the words, trimmed');
select is(
  (select count(*)::int from public.messages m join public.threads t on t.id = m.thread_id where t.agent_id = '30000000-0000-0000-0000-000000000001'),
  2, '... in the agent''s chat');
select throws_ok(
  $$ select public.ask_about_proposal('30000000-0000-0000-0000-000000000001', 'Otra cosa', 'Hola') $$,
  'P0002', 'proposal not found', 'only about the proposal it has now');
select throws_ok(
  $$ select public.ask_about_proposal('30000000-0000-0000-0000-000000000001', 'Proveedores', '   ') $$,
  '22023', null, 'a question needs words');

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select throws_ok(
  $$ select public.ask_about_proposal('30000000-0000-0000-0000-000000000001', 'Proveedores', 'Hola') $$,
  'P0002', 'agent not found', 'another organisation learns nothing');

set local role anon;
select throws_ok(
  $$ select public.ask_about_proposal('30000000-0000-0000-0000-000000000001', 'Proveedores', 'Hola') $$,
  '42501', null, 'anon cannot call it');

select * from finish();
rollback;
