-- The words of the agents the engine names go after 90 days (20261227100000_agent_words_expire.sql): their chats, what
-- they wrote elsewhere, the copies made of both and their runs' texts; never another agent's or another organisation's,
-- nor anything younger; and what pointed at a message that went still reads.
begin;
select plan(30);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'carla@example.com');
insert into public.organizations (id, slug, name) values
  ('10000000-0000-0000-0000-000000000001', 'panaderia', 'Panadería'),
  ('10000000-0000-0000-0000-000000000002', 'taller', 'Taller');
insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000c', 'owner', 'Carla');
insert into public.agents (id, org_id, name, ghost, department, member_default) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Comunidad', 'base', 'producto', 'talk'),
  ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'Finanzas', 'base', 'finanzas', 'talk'),
  ('20000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000002', 'Comunidad', 'base', 'producto', 'talk');

create temporary table chats (name text primary key, id uuid) on commit drop;
grant all on chats to authenticated, service_role;
insert into chats values
  ('comunidad', public.agent_chat('20000000-0000-0000-0000-000000000001')),
  ('finanzas', public.agent_chat('20000000-0000-0000-0000-000000000002')),
  ('taller', public.agent_chat('20000000-0000-0000-0000-000000000003')),
  ('general', (select id from public.threads where org_id = '10000000-0000-0000-0000-000000000001' and kind = 'general'));

-- A message `days` old; `n` is the end of its id.
create function pg_temp.said(n integer, chat text, days integer, by_agent uuid, parts jsonb, answers integer default null, short_for integer default null)
returns void language sql as $$
  insert into public.messages (id, thread_id, org_id, author_kind, author_user, author_agent, author_name, parts, created_at, reply_to, short_of)
  select ('40000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid, t.id, t.org_id,
         case when by_agent is null then 'person' else 'agent' end,
         case when by_agent is null then '00000000-0000-0000-0000-00000000000a'::uuid end,
         by_agent, 'x', parts, now() - make_interval(days => days),
         ('40000000-0000-0000-0000-' || lpad(answers::text, 12, '0'))::uuid, ('40000000-0000-0000-0000-' || lpad(short_for::text, 12, '0'))::uuid
  from public.threads t where t.id = (select id from chats where name = chat);
$$;
create function pg_temp.msg(n integer) returns uuid language sql immutable as $$ select ('40000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.here(n integer) returns boolean language sql stable as $$ select exists (select 1 from public.messages where id = pg_temp.msg(n)) $$;
create function pg_temp.txt(t text) returns jsonb language sql immutable as $$ select jsonb_build_array(jsonb_build_object('type', 'text', 'text', t)) $$;
create function pg_temp.quoting(kind text, n integer, t text) returns jsonb language sql immutable as $$
  select jsonb_build_array(jsonb_build_object('type', kind, 'messageId', pg_temp.msg(n), 'authorName', 'Comunidad', 'kind', 'text', 'text', 'palabras ajenas',
    'about', jsonb_build_object('type', 'document', 'name', 'ajeno.pdf')), jsonb_build_object('type', 'text', 'text', t))
$$;

select pg_temp.said(1, 'comunidad', 91, '20000000-0000-0000-0000-000000000001', pg_temp.txt('palabras ajenas'));
select pg_temp.said(2, 'comunidad', 91, null, pg_temp.quoting('quote', 1, 'una persona las cita'));
select pg_temp.said(3, 'comunidad', 89, null, pg_temp.quoting('quote', 1, 'contesto'), 1);
select pg_temp.said(4, 'comunidad', 88, '20000000-0000-0000-0000-000000000001', pg_temp.txt('reciente'), 3);
select pg_temp.said(5, 'finanzas', 200, '20000000-0000-0000-0000-000000000002', pg_temp.txt('palabras de Finanzas'));
select pg_temp.said(6, 'finanzas', 80, null, pg_temp.quoting('forward', 1, 'mira esto'));
select pg_temp.said(7, 'finanzas', 80, null, pg_temp.quoting('quote', 5, 'y esto'));
select pg_temp.said(8, 'finanzas', 120, '20000000-0000-0000-0000-000000000001', pg_temp.txt('Comunidad, traída a otro chat'));
select pg_temp.said(9, 'taller', 200, '20000000-0000-0000-0000-000000000003', pg_temp.txt('palabras del taller'));
select pg_temp.said(10, 'general', 95, null, pg_temp.txt('@Comunidad ¿qué tal?'));
select pg_temp.said(11, 'comunidad', 95, null, pg_temp.txt('@Comunidad ¿qué tal?'));
select pg_temp.said(12, 'general', 88, '20000000-0000-0000-0000-000000000001', pg_temp.txt('corto'), 10, 11);
select pg_temp.said(13, 'general', 80, null, pg_temp.quoting('quote', 12, 'gracias'));

update public.threads set pinned_message = pg_temp.msg(1) where id = (select id from chats where name = 'comunidad');
insert into public.conversation_summaries (thread_id, agent_id, org_id, summary, through_at, through_message)
select c.id, a.id, a.org_id, 'resumen', now() - interval '60 days', pg_temp.msg(5)
from (values ('comunidad', '20000000-0000-0000-0000-000000000001'::uuid), ('finanzas', '20000000-0000-0000-0000-000000000002')) v (chat, agent)
join chats c on c.name = v.chat join public.agents a on a.id = v.agent;
insert into public.message_reports (org_id, user_id, message_id, reason, said, carried) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', pg_temp.msg(1), 'offensive', 'palabras ajenas', '{}'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', pg_temp.msg(5), 'offensive', 'palabras de Finanzas', '{}');
insert into public.push_outbox (user_id, org_id, kind, thread_id, message_id, title, body, data)
select '00000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-000000000001', 'reply', id, pg_temp.msg(1), 'Comunidad', 'Te necesita', '{}' from chats where name = 'comunidad';

insert into public.agent_runs (id, org_id, agent_id, origin, state, started_at, brief, summary, headline, message_id, nonce_hash) values
  ('50000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'event', 'done', now() - interval '91 days', 'palabras ajenas', 'resumen', 'titular', pg_temp.msg(1), null),
  ('50000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'event', 'done', now() - interval '89 days', 'reciente', 'resumen', 'titular', null, null),
  ('50000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', 'event', 'done', now() - interval '200 days', 'de Finanzas', 'resumen', 'titular', null, null),
  ('50000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000003', 'event', 'done', now() - interval '200 days', 'del taller', 'resumen', 'titular', null, null);

insert into storage.objects (bucket_id, name, created_at)
select b.bucket, t.org_id || '/' || t.id || '/' || f.file, now() - make_interval(days => f.days)
from chats c join public.threads t on t.id = c.id
cross join (values ('viejo.pdf', 91), ('nuevo.pdf', 89)) f (file, days)
cross join (values ('documents'), ('voice-notes')) b (bucket)
where c.name in ('comunidad', 'finanzas', 'taller');

-- Nobody in the app.
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select throws_ok($$ select * from public.expire_agent_words(array['20000000-0000-0000-0000-000000000001'::uuid], now()) $$,
  '42501', 'permission denied for function expire_agent_words', 'not even an owner deletes a chat this way');
select throws_ok($$ select * from public.expired_agent_files(array['20000000-0000-0000-0000-000000000001'::uuid], now()) $$,
  '42501', 'permission denied for function expired_agent_files', '... nor lists its files');

set local role service_role;
select results_eq($$ select * from public.expire_agent_words('{}', now()) $$, $$ values (0, 0, 0, 0) $$, 'naming no agent deletes nothing');
select results_eq($$ select * from public.expire_agent_words(array['20000000-0000-0000-0000-000000000001'::uuid], null) $$, $$ values (1, 0, 0, 0) $$, '... nor does naming no date');
select results_eq(
  $$ select bucket, right(name, 9) from public.expired_agent_files(array['20000000-0000-0000-0000-000000000001'::uuid], now() - interval '90 days') order by 1 $$,
  $$ values ('documents', 'viejo.pdf'), ('voice-notes', 'viejo.pdf') $$, 'the files past their 90 days, of its chat alone');

-- The oldest first, a batch at a time.
select results_eq($$ select messages from public.expire_agent_words(array['20000000-0000-0000-0000-000000000001'::uuid], now() - interval '90 days', 1) $$,
  $$ values (1) $$, 'a batch deletes no more than it is told');
select ok(not pg_temp.here(8), '... the oldest: what it wrote in another agent''s chat');
select results_eq($$ select * from public.expire_agent_words(array['20000000-0000-0000-0000-000000000001'::uuid], now() - interval '90 days') $$,
  $$ values (1, 4, 3, 0) $$, 'the next takes the rest: four messages, three quotes of them emptied; the run went with the first');

select ok(not pg_temp.here(1) and not pg_temp.here(2) and not pg_temp.here(11), 'its chat''s old messages went, people''s too');
select ok(pg_temp.here(3) and pg_temp.here(4), '... and those of 89 days and less stay');
select ok(not pg_temp.here(12), 'its short answer in General goes with what it answered');
select ok(pg_temp.here(10), '... and what the person wrote in General stays');
select ok(pg_temp.here(5) and pg_temp.here(6) and pg_temp.here(7), 'another agent''s chat stays, however old');
select ok(pg_temp.here(9), '... and so does another organisation''s');

select results_eq($$ select parts->0->>'text', parts->0 ? 'about', parts->1->>'text', reply_to from public.messages where id = pg_temp.msg(3) $$,
  $$ values ('', false, 'contesto', null::uuid) $$, 'a younger reply keeps its own words and loses the quoted ones');
select is((select parts->0->>'text' from public.messages where id = pg_temp.msg(6)), '', '... as a forward to another chat does');
select is((select parts->0->>'text' from public.messages where id = pg_temp.msg(13)), '', '... and a quote of the short answer');
select is((select parts->0->>'text' from public.messages where id = pg_temp.msg(7)), 'palabras ajenas', 'a quote of a message that stays is whole');

select is((select count(*)::int from public.conversation_summaries where agent_id = '20000000-0000-0000-0000-000000000001'), 0, 'its chat''s summary goes');
select is((select count(*)::int from public.conversation_summaries where agent_id = '20000000-0000-0000-0000-000000000002'), 1, '... and another agent''s stays, though a message in its chat went');
select results_eq($$ select said from public.message_reports order by said $$, $$ values (''), ('palabras de Finanzas') $$, 'a report of a message that went says only its reason');
select is((select count(*)::int from public.push_outbox where message_id = pg_temp.msg(1)), 0, 'its push goes');

select results_eq($$ select brief, summary, headline, state, message_id from public.agent_runs where id = '50000000-0000-0000-0000-000000000001' $$,
  $$ values (null::text, null::text, null::text, 'done', null::uuid) $$, 'a run past its 90 days keeps when it was and how it ended, not its words');
select is((select count(*)::int from public.agent_runs where brief is not null and summary is not null and headline is not null), 3, 'the younger one and the others'' keep theirs');
select results_eq($$ select * from public.expire_agent_words(array['20000000-0000-0000-0000-000000000001'::uuid], now() - interval '90 days') $$,
  $$ values (1, 0, 0, 0) $$, 'again, there is nothing left to do');
select is((select agents from public.expire_agent_words(array['20000000-0000-0000-0000-00000000dead'::uuid], now())), 0, 'an agent that doesn''t exist is told');

-- As a person reads the chat afterwards.
set local role authenticated;
select results_eq(
  $$ select last_text, unread from public.my_threads('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001') $$,
  $$ values ('reciente', true) $$, 'the list of chats shows the latest message left');
select is((select pinned_message from public.threads where id = (select id from chats where name = 'comunidad')), null, 'the pinned message is unpinned');
select is((select count(*)::int from public.search_messages((select id from chats where name = 'comunidad'), 'ajenas')), 0, 'the search finds none of it');

reset role;
select public.expire_agent_words(array['20000000-0000-0000-0000-000000000001'::uuid], now() + interval '1 minute');
set local role authenticated;
select results_eq(
  $$ select last_text, unread from public.my_threads('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001') $$,
  $$ values (null::text, false) $$, 'a chat left with none still lists, with nothing unread');

select * from finish();
rollback;
