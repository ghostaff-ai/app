-- An agent's answer in General is a line or two; the rest is in its own chat
-- (20261222300000_general_short_answers.sql): a mention is passed on once, General's short message follows the
-- agent's answers there, whatever wrote them, and only the answer itself notifies.
begin;
select plan(24);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'bea@example.com');
insert into public.organizations (id, slug, name) values
  ('10000000-0000-0000-0000-000000000001', 'panaderia', 'Panadería'),
  ('10000000-0000-0000-0000-000000000002', 'taller', 'Taller');
insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'member', 'Bea');
insert into public.agents (id, org_id, name, ghost, department, member_default) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Finanzas', 'finanzas', 'finanzas', 'none'),
  ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'Redes', 'redes', 'marketing', 'talk'),
  ('20000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000002', 'Ajeno', 'redes', 'marketing', 'talk');
insert into public.device_tokens (user_id, token, platform, bundle_id, time_zone) values
  ('00000000-0000-0000-0000-00000000000a', 'tok-a', 'android', 'ai.ghostaff.app.dev', 'Europe/Madrid');

-- The short text.
select is(public.short_text(E'## Hecho\n\nMás cosas'), 'Hecho', 'the first paragraph, without its marks');
select is(public.short_text('**230** en [Drive](https://x.y/z)'), '230 en Drive', 'bold and links read as their words');
select ok(length(public.short_text(repeat('palabra ', 100))) <= 200, 'never over 200 characters');
select ok(public.short_text(repeat('palabra ', 100)) like '%palabra…', '... cut between words');
select ok(length(public.short_text(repeat('x', 500))) = 200, '... or within one when it is all there is');
select is(public.short_text(null), '', 'nothing said is empty');

create temporary table ids (name text primary key, id uuid) on commit drop;
insert into ids select 'general', id from public.threads where org_id = '10000000-0000-0000-0000-000000000001' and kind = 'general';
insert into public.messages (id, thread_id, org_id, author_kind, author_user, author_name, parts)
select x.id::uuid, (select id from ids where name = 'general'), '10000000-0000-0000-0000-000000000001', 'person', x.who::uuid, x.name, '[{"type": "text", "text": "@Finanzas guarda esto"}]'
from (values
  ('40000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'Ana'),
  ('40000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000b', 'Bea')) as x(id, who, name);

-- Passed on once, with the short message waiting.
insert into ids select 'passed', public.pass_to_agent('40000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', '[{"type": "said_before", "from": "General", "text": ""}]');
insert into ids select 'chat', public.agent_chat('20000000-0000-0000-0000-000000000001');
select results_eq(
  $$ select thread_id, author_user, author_name, passed_on from public.messages where id = (select id from ids where name = 'passed') $$,
  $$ select id, '00000000-0000-0000-0000-00000000000a'::uuid, 'Ana'::text, true from ids where name = 'chat' $$,
  'a mention becomes its author''s message in the agent''s chat, marked as passed on');
select results_eq(
  $$ select state, reply_to from public.messages where short_of = (select id from ids where name = 'passed') $$,
  $$ values ('working'::text, '40000000-0000-0000-0000-000000000001'::uuid) $$,
  '... and General has one short message waiting, tied to the message that asked');
select is(public.pass_to_agent('40000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', '[{"type": "said_before"}]'), null, 'the same mention is not passed on twice');
select isnt(public.pass_to_agent('40000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', '[{"type": "said_before"}]'), null, 'another agent mentioned in it gets it too, while the first still works');
select throws_ok(
  $$ select public.pass_to_agent('40000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000001', '[{"type": "said_before"}]') $$,
  '42501', null, 'not to an agent its author may not talk to');
select throws_ok(
  $$ select public.pass_to_agent('40000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000003', '[{"type": "said_before"}]') $$,
  '42501', null, '... nor to another organisation''s');
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select throws_ok(
  $$ select public.pass_to_agent('40000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', '[{"type": "said_before"}]') $$,
  '42501', null, 'only the engine passes on');
reset role;

-- The quick answer, with the short version the agent wrote.
delete from public.push_outbox;
insert into public.messages (id, thread_id, org_id, author_kind, author_agent, author_name, parts, state, reply_to)
select '40000000-0000-0000-0000-000000000003', c.id, '10000000-0000-0000-0000-000000000001', 'agent', '20000000-0000-0000-0000-000000000001', 'Finanzas', '[]', 'working', p.id
from ids c, ids p where c.name = 'chat' and p.name = 'passed';
update public.messages set state = 'done', finished_at = now(), parts = jsonb_build_array(jsonb_build_object('type', 'text', 'text', E'Me pongo con ello y te digo.\n\n<corto>Lo estoy archivando.</corto>'))
where id = '40000000-0000-0000-0000-000000000003';
select is((select parts->0->>'text' from public.messages where id = '40000000-0000-0000-0000-000000000003'), 'Me pongo con ello y te digo.', 'the short version leaves the answer''s words');
select results_eq(
  $$ select state, parts->0->>'text', short_answer from public.messages where short_of = (select id from ids where name = 'passed') $$,
  $$ values ('done'::text, 'Lo estoy archivando.'::text, '40000000-0000-0000-0000-000000000003'::uuid) $$,
  '... and is what General shows, opening that answer');
select results_eq(
  $$ select user_id, body, data->>'route' from public.push_outbox $$,
  $$ values ('00000000-0000-0000-0000-00000000000a'::uuid, 'Te ha contestado'::text, '/chat/20000000-0000-0000-0000-000000000001'::text) $$,
  'one push, for the answer, opening the agent''s chat');

-- Its deep run's report, after Ana wrote something else in that chat.
insert into public.messages (id, thread_id, org_id, author_kind, author_user, author_name, parts)
select '40000000-0000-0000-0000-000000000004', id, '10000000-0000-0000-0000-000000000001', 'person', '00000000-0000-0000-0000-00000000000a', 'Ana', '[{"type": "text", "text": "Otra cosa"}]' from ids where name = 'chat';
insert into ids select 'report', public.post_in_thread_replying(
  (select id from ids where name = 'chat'), '20000000-0000-0000-0000-000000000001', E'Archivada la **230**.\n\nDetalle largo.',
  '00000000-0000-0000-0000-00000000000a', (select id from ids where name = 'passed'));
select is((select reply_to from public.messages where id = (select id from ids where name = 'report')), (select id from ids where name = 'passed'), 'a report answers the message its run came from, not the latest');
select results_eq(
  $$ select parts->0->>'text', short_answer from public.messages where short_of = (select id from ids where name = 'passed') $$,
  $$ select 'Archivada la 230.'::text, id from ids where name = 'report' $$,
  '... and General''s same message says it, from its first words when the agent wrote no short version');
select is((select count(*) from public.messages where thread_id = (select id from ids where name = 'general') and author_agent = '20000000-0000-0000-0000-000000000001'), 1::bigint, '... never a second one');
insert into ids select 'loose', public.post_in_thread_replying((select id from ids where name = 'chat'), '20000000-0000-0000-0000-000000000001', 'x', '00000000-0000-0000-0000-00000000000a', null);
select is(
  (select reply_to from public.messages where id = (select id from ids where name = 'loose')),
  '40000000-0000-0000-0000-000000000004'::uuid, 'without the message it came from, it answers the asker''s latest');

-- A decision is never in General: it says the agent needs someone.
update public.messages set parts = parts || '[{"type": "decision", "decisionId": "50000000-0000-0000-0000-000000000001", "question": "¿La pago?"}]'
where id = (select id from ids where name = 'report');
select results_eq(
  $$ select ping, jsonb_array_length(parts) from public.messages where short_of = (select id from ids where name = 'passed') $$,
  $$ values ('te_necesita'::text, 1) $$, 'an answer with a decision says it needs someone, without the card');

-- One reply to a burst answers what was passed on before it.
insert into ids select 'redes', public.agent_chat('20000000-0000-0000-0000-000000000002');
insert into public.messages (id, thread_id, org_id, author_kind, author_user, author_name, parts)
select '40000000-0000-0000-0000-000000000005', id, '10000000-0000-0000-0000-000000000001', 'person', '00000000-0000-0000-0000-00000000000a', 'Ana', '[{"type": "text", "text": "Y rápido"}]' from ids where name = 'redes';
insert into public.messages (thread_id, org_id, author_kind, author_agent, author_name, parts, state, reply_to)
select id, '10000000-0000-0000-0000-000000000001', 'agent', '20000000-0000-0000-0000-000000000002', 'Redes', '[{"type": "text", "text": "No he podido."}]', 'failed', '40000000-0000-0000-0000-000000000005' from ids where name = 'redes';
select results_eq(
  $$ select state, parts->0->>'text' from public.messages where thread_id = (select id from ids where name = 'general') and author_agent = '20000000-0000-0000-0000-000000000002' $$,
  $$ values ('failed'::text, 'No he podido.'::text) $$, 'a reply to a later message of the same burst ends the short one waiting, a failure too');

-- An answer to something else changes nothing in General.
insert into public.messages (thread_id, org_id, author_kind, author_agent, author_name, parts, state, reply_to)
select id, '10000000-0000-0000-0000-000000000001', 'agent', '20000000-0000-0000-0000-000000000001', 'Finanzas', '[{"type": "text", "text": "Lo otro"}]', 'done', '40000000-0000-0000-0000-000000000004' from ids where name = 'chat';
select is((select parts->0->>'text' from public.messages where short_of = (select id from ids where name = 'passed')), 'Archivada la 230.', 'an answer to something else leaves it as it was');
select is((select count(*) from public.messages where thread_id = (select id from ids where name = 'general') and state = 'working'), 0::bigint, 'nothing is left waiting');

select * from finish();
rollback;
