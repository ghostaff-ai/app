-- What a person's app sends, stored once (20261224100000_send_message.sql): the same id again changes nothing, it is
-- never written as somebody else, and every way in keeps the rights of the functions it stands beside.
begin;
select plan(29);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'bea@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'carla@example.com');
insert into public.organizations (id, slug, name) values
  ('10000000-0000-0000-0000-000000000001', 'panaderia', 'Panadería'),
  ('10000000-0000-0000-0000-000000000002', 'taller', 'Taller');
insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'member', 'Bea'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000c', 'owner', 'Carla');
insert into public.agents (id, org_id, name, ghost, department, member_default) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Finanzas', 'finanzas', 'finanzas', 'none');
insert into public.agent_photos (agent_id, org_id, blocks, skipped, sha, updated_at, proposal) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '[]', '[]', 'x', now(),
   '{"title": "Proveedores", "why": null, "block": {"kind": "list", "title": "Proveedores", "items": []}}');
insert into public.decisions (id, org_id, record_id, source_path, area, kind, question, context, proposed_by, created_on, agent_id) values
  ('50000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'a', 'por-decidir/a.yaml', 'finanzas', 'precio', '¿Pago?', 'ctx', 'finanzas', '2026-12-10', '20000000-0000-0000-0000-000000000001'),
  ('50000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002', 'b', 'por-decidir/b.yaml', 'finanzas', 'precio', '¿Otra?', 'ctx', 'finanzas', '2026-12-10', null);

create temporary table ids (name text primary key, id uuid) on commit drop;
grant all on ids to authenticated;
insert into ids select 'general', id from public.threads where org_id = '10000000-0000-0000-0000-000000000001' and kind = 'general';

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';

-- To an agent nobody has written to yet: it opens its chat.
select is(
  (select id from public.send_message('40000000-0000-0000-0000-000000000001', '  Hola  ', target_agent => '20000000-0000-0000-0000-000000000001', sender => '00000000-0000-0000-0000-00000000000a')),
  '40000000-0000-0000-0000-000000000001'::uuid, 'the message has the id the phone gave it');
insert into ids select 'chat', id from public.threads where agent_id = '20000000-0000-0000-0000-000000000001' and kind = 'agent';
select is(
  (select row(thread_id, author_name, passed_on, parts)::text from public.messages where id = '40000000-0000-0000-0000-000000000001'),
  (select row((select id from ids where name = 'chat'), 'Ana', false, '[{"type": "text", "text": "Hola"}]'::jsonb)::text),
  '... in the agent''s chat, signed, the person''s own words, trimmed');

-- Sent again: once.
select is(
  (select parts->0->>'text' from public.send_message('40000000-0000-0000-0000-000000000001', 'Hola', target_agent => '20000000-0000-0000-0000-000000000001')),
  'Hola', 'sent again, it answers with the one stored');
select is((select count(*) from public.messages where thread_id = (select id from ids where name = 'chat')), 1::bigint, '... and stores nothing more');

-- Never as somebody else.
select throws_ok(
  $$ select public.send_message('40000000-0000-0000-0000-000000000009', 'De Bea', target_thread => (select id from ids where name = 'general'), sender => '00000000-0000-0000-0000-00000000000b') $$,
  '28000', null, 'what Bea wrote is refused while Ana is signed in');
select is((select count(*) from public.messages where id = '40000000-0000-0000-0000-000000000009'), 0::bigint, '... and not stored');

-- What it quotes.
select is(
  (select parts->0->>'messageId' from public.send_message('40000000-0000-0000-0000-000000000002', 'Sigo', target_agent => '20000000-0000-0000-0000-000000000001', quoted => '40000000-0000-0000-0000-000000000001')),
  '40000000-0000-0000-0000-000000000001', 'a reply to an agent carries what it quotes');
select is(
  (select parts from public.send_message('40000000-0000-0000-0000-000000000003', 'Aun así', target_thread => (select id from ids where name = 'general'), quoted => '40000000-0000-0000-0000-000000000001')),
  '[{"type": "text", "text": "Aun así"}]'::jsonb, 'a quote that isn''t in that chat is left out, and the words go');
select is(
  (select parts->0 from public.send_message('40000000-0000-0000-0000-000000000004', '¿Seguro?', target_agent => '20000000-0000-0000-0000-000000000001', about_decision => '50000000-0000-0000-0000-000000000001')),
  '{"type": "decision_quote", "decisionId": "50000000-0000-0000-0000-000000000001", "question": "¿Pago?"}'::jsonb, 'about a decision, it quotes it');
select throws_ok(
  $$ select public.send_message(gen_random_uuid(), 'x', target_agent => '20000000-0000-0000-0000-000000000001', about_decision => '50000000-0000-0000-0000-000000000002') $$,
  'P0002', 'decision not found', '... never another organisation''s');
select is(
  (select parts->0 from public.send_message('40000000-0000-0000-0000-000000000005', '¿Qué es?', target_agent => '20000000-0000-0000-0000-000000000001', about_proposal => 'Proveedores')),
  '{"type": "proposal_quote", "agentId": "20000000-0000-0000-0000-000000000001", "title": "Proveedores"}'::jsonb, 'about a photo proposal, it quotes it');
select throws_ok(
  $$ select public.send_message(gen_random_uuid(), 'x', target_agent => '20000000-0000-0000-0000-000000000001', about_proposal => 'Otra') $$,
  'P0002', 'proposal not found', '... only the one it has now');

reset role;
insert into public.messages (id, thread_id, org_id, author_kind, author_agent, author_name, parts, state) values
  ('40000000-0000-0000-0000-0000000000a1', (select id from ids where name = 'chat'), '10000000-0000-0000-0000-000000000001', 'agent', '20000000-0000-0000-0000-000000000001', 'Finanzas', '[{"type": "text", "text": "¿Lo publico?"}]', 'done');
insert into public.agent_actions (id, org_id, thread_id, message_id, agent_id, tool, input, label) values
  ('60000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', (select id from ids where name = 'chat'), '40000000-0000-0000-0000-0000000000a1', '20000000-0000-0000-0000-000000000001', 'publish', '{}', 'Publicar');
set local role authenticated;
select is(
  (select parts->0->>'messageId' from public.send_message('40000000-0000-0000-0000-000000000006', 'Mejor mañana', target_thread => (select id from ids where name = 'chat'), about_action => '60000000-0000-0000-0000-000000000001')),
  '40000000-0000-0000-0000-0000000000a1', 'about an action, it quotes the message with its card');
select is(
  (select parts from public.send_message('40000000-0000-0000-0000-000000000007', 'Aquí no', target_thread => (select id from ids where name = 'general'), about_action => '60000000-0000-0000-0000-000000000001')),
  '[{"type": "text", "text": "Aquí no"}]'::jsonb, '... and only in the chat it is in');

-- What it needs.
select throws_ok($$ select public.send_message(gen_random_uuid(), '   ', target_thread => (select id from ids where name = 'general')) $$, '22023', null, 'a message needs words');
select throws_ok($$ select public.send_message(gen_random_uuid(), repeat('a', 8001), target_thread => (select id from ids where name = 'general')) $$, '22023', null, '... and at most 8000 characters');
select throws_ok($$ select public.send_message(null, 'x', target_thread => (select id from ids where name = 'general')) $$, '22023', null, '... an id');
select throws_ok($$ select public.send_message(gen_random_uuid(), 'x') $$, '22023', null, '... and a chat');
select throws_ok(
  $$ select public.send_message(gen_random_uuid(), 'x', target_thread => (select id from ids where name = 'general'), target_agent => '20000000-0000-0000-0000-000000000001') $$,
  '22023', null, '... only one');

-- A member the agent isn't open to.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select lives_ok($$ select public.send_message(gen_random_uuid(), 'Buenas', target_thread => (select id from ids where name = 'general')) $$, 'a member writes in General');
select throws_ok(
  $$ select public.send_message(gen_random_uuid(), 'x', target_agent => '20000000-0000-0000-0000-000000000001') $$,
  '42501', 'you may not talk to this agent', '... not to an agent closed to them');
select throws_ok(
  $$ select public.send_message(gen_random_uuid(), 'x', target_thread => (select id from ids where name = 'chat')) $$,
  '42501', 'you may not write in this thread', '... nor in its chat by its id');
select throws_ok(
  $$ select public.send_message('40000000-0000-0000-0000-000000000001', 'x', target_thread => (select id from ids where name = 'general')) $$,
  '23505', null, 'an id somebody else used is refused, and shows nothing of theirs');

-- Another organisation.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select throws_ok(
  $$ select public.send_message(gen_random_uuid(), 'x', target_thread => (select id from ids where name = 'general')) $$,
  '42501', null, 'another organisation''s owner can''t write in General');
select throws_ok(
  $$ select public.send_message(gen_random_uuid(), 'x', target_agent => '20000000-0000-0000-0000-000000000001') $$,
  '42501', null, '... nor to its agents');

-- Its answer lost, and the person out of the chat by the time their phone asks again: it was stored.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
reset role;
delete from public.memberships where user_id = '00000000-0000-0000-0000-00000000000b';
update public.messages set id = '40000000-0000-0000-0000-0000000000b1' where author_user = '00000000-0000-0000-0000-00000000000b';
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select is(
  (select parts->0->>'text' from public.send_message('40000000-0000-0000-0000-0000000000b1', 'Buenas', target_thread => (select id from ids where name = 'general'))),
  'Buenas', 'what was stored answers as stored, whatever changed since');
select throws_ok(
  $$ select public.send_message(gen_random_uuid(), 'x', target_thread => (select id from ids where name = 'general')) $$,
  '42501', null, '... and nothing new gets in');

-- Nobody signed in.
set local role anon;
select throws_ok(
  $$ select public.send_message(gen_random_uuid(), 'x', target_thread => '00000000-0000-0000-0000-000000000000') $$,
  '42501', null, 'anon cannot call it');
reset role;
set local role authenticated;
set local request.jwt.claims = '{"role": "authenticated"}';
select throws_ok(
  $$ select public.send_message(gen_random_uuid(), 'x', target_thread => '00000000-0000-0000-0000-000000000000') $$,
  '28000', null, '... nor a session of nobody');

select * from finish();
rollback;
