-- Comments on an episode (20261223700000_episode_comments.sql, escuchar.md decision 8): whoever may hear it reads and
-- writes them, another organisation never does; a tagged person who may hear it is told once; a tagged agent its
-- author may talk to owes an answer, which follows what it says in its chat.
begin;
select plan(39);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'beto@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'carla@example.com'),
  ('00000000-0000-0000-0000-00000000000d', 'dani@example.com');
insert into public.organizations (id, slug, name) values
  ('10000000-0000-0000-0000-000000000001', 'panaderia', 'Panadería'),
  ('10000000-0000-0000-0000-000000000002', 'taller', 'Taller');
insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'member', 'Ana María'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000d', 'member', 'Dani'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000c', 'owner', 'Carla');
insert into public.agents (id, org_id, name, ghost, department, member_default) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Productor', 'base', 'marketing', 'read'),
  ('30000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'Legal', 'base', 'legal', 'talk'),
  ('30000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000002', 'Radio', 'redes', 'marketing', 'talk');
-- Dani doesn't see Productor, so not its programme.
insert into public.agent_access (org_id, agent_id, user_id, level) values
  ('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000d', 'none');
insert into public.device_tokens (user_id, token, platform, bundle_id, time_zone) values
  ('00000000-0000-0000-0000-00000000000a', 'tok-a', 'android', 'ai.ghostaff.app.dev', 'Europe/Madrid'),
  ('00000000-0000-0000-0000-00000000000b', 'tok-b', 'android', 'ai.ghostaff.app.dev', 'Europe/Madrid');
insert into public.programs (id, org_id, agent_id, key, name, last_number) values
  ('40000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'la mesa', 'La Mesa', 7);
insert into public.episodes (id, org_id, program_id, agent_id, number, title, published_on, summary, audios) values
  ('50000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 7, 'La ley', '2026-12-21', 'Uno', '[{"lang":"es","path":"a/b/c.mp3","mediaType":"audio/mpeg"}]');

-- Who a text tags.
create temporary table tags as select 1 as n, * from public.tagged_in('@ana maría mira', '10000000-0000-0000-0000-000000000001')
  union all select 2, * from public.tagged_in('hola @Ana, y @Productor.', '10000000-0000-0000-0000-000000000001')
  union all select 3, * from public.tagged_in('correo@Ana y @Anabel y @Carla y @Radio', '10000000-0000-0000-0000-000000000001');
select results_eq($$ select user_id from tags where n = 1 $$, $$ values ('00000000-0000-0000-0000-00000000000b'::uuid) $$, 'the longest name wins, in any case');
select is((select count(*)::int from tags where n = 2 and (user_id = '00000000-0000-0000-0000-00000000000a' or agent_id = '30000000-0000-0000-0000-000000000001')), 2, 'people and agents, before a comma or a full stop');
select is((select count(*)::int from tags where n = 3), 0, 'not inside a word, nor a longer name, nor another organisation''s');

delete from public.push_outbox;
set local role authenticated;

-- Ana María may only read Productor: she comments, and tags Ana, Dani (who can't hear it) and both agents.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select results_eq(
  $$ select author_kind, author_name, state, at_ms, answers from public.add_episode_comment('60000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001', ' @Ana @Dani @Productor @Legal ¿y esto? ', 130000, 'es') $$,
  $$ values ('person'::text, 'Ana María'::text, 'done'::text, 130000, null::uuid), ('agent', 'Legal', 'working', null, '60000000-0000-0000-0000-000000000001') $$,
  'who may read the agent comments; only an agent she may talk to owes an answer');
select is((select body from public.episode_comments where id = '60000000-0000-0000-0000-000000000001'), '@Ana @Dani @Productor @Legal ¿y esto?', 'its words, trimmed');
select is((select count(*)::int from public.add_episode_comment('60000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001', 'otra vez')), 2, 'sent again it comes back as it was');
select is((select count(*)::int from public.episode_comments), 2, '... and is not written twice');
select throws_ok($$ select public.add_episode_comment(gen_random_uuid(), '50000000-0000-0000-0000-000000000001', '   ') $$, '22023', null, 'an empty comment is refused');
select throws_ok($$ select public.add_episode_comment(gen_random_uuid(), '50000000-0000-0000-0000-000000000001', repeat('x', 2001)) $$, '22023', null, '... and one too long');
select throws_ok($$ select public.add_episode_comment(gen_random_uuid(), '50000000-0000-0000-0000-000000000001', 'x', null, null, gen_random_uuid()) $$, 'P0002', null, '... and an answer to nothing');
select throws_ok($$ insert into public.episode_comments (org_id, episode_id, author_kind, author_name) values ('10000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001', 'person', 'x') $$, '42501', null, 'nobody writes the table');
select throws_ok($$ select public.pass_comment_to_agent(gen_random_uuid(), '[{}]') $$, '42501', null, 'only the engine passes on');
select throws_ok($$ select public.episode_comments_waiting() $$, '42501', null, '... and asks what waits');

-- Another organisation's member, and one of this one who can't see the agent.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select is((select count(*)::int from public.episode_comments), 0, 'another organisation sees none');
select throws_ok($$ select public.add_episode_comment(gen_random_uuid(), '50000000-0000-0000-0000-000000000001', 'hola') $$, 'P0002', null, '... nor writes one');
select throws_ok($$ select public.delete_episode_comment('60000000-0000-0000-0000-000000000001') $$, 'P0002', null, '... nor deletes one');
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000d", "role": "authenticated"}';
select is((select count(*)::int from public.episode_comments), 0, 'who can''t see the agent sees none');
select throws_ok($$ select public.add_episode_comment(gen_random_uuid(), '50000000-0000-0000-0000-000000000001', 'hola') $$, 'P0002', null, '... nor writes one');

-- Ana answers: under the comment, even when it answers an answer.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select throws_ok($$ select public.add_episode_comment('60000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001', 'mío') $$, '42501', null, 'another''s comment is not overwritten by its id');
select lives_ok($$ select public.add_episode_comment('60000000-0000-0000-0000-000000000002', '50000000-0000-0000-0000-000000000001', 'Lo miro', null, null, '60000000-0000-0000-0000-000000000001') $$, 'an answer');
select lives_ok($$ select public.add_episode_comment('60000000-0000-0000-0000-000000000003', '50000000-0000-0000-0000-000000000001', '@Ana hecho', null, null, '60000000-0000-0000-0000-000000000002') $$, 'an answer to the answer');
select is((select parent_id from public.episode_comments where id = '60000000-0000-0000-0000-000000000003'), '60000000-0000-0000-0000-000000000001'::uuid, '... hangs from the same comment');
select throws_ok($$ select public.delete_episode_comment('60000000-0000-0000-0000-000000000001') $$, '42501', null, 'only its author deletes a comment');
reset role;

select results_eq(
  $$ select user_id, title, body, data->>'route' from public.push_outbox $$,
  $$ values ('00000000-0000-0000-0000-00000000000a'::uuid, 'Ana María'::text, 'Te ha mencionado en La Mesa, episodio 7'::text,
     '/programa/40000000-0000-0000-0000-000000000001?episodio=50000000-0000-0000-0000-000000000001&comentario=60000000-0000-0000-0000-000000000001'::text) $$,
  'one push, to the tagged person who may hear it: not to who can''t, nor to oneself');

-- The agent answers in its chat.
create temporary table ids (name text primary key, id uuid) on commit drop;
insert into ids select 'waiting', id from public.episode_comments where answers = '60000000-0000-0000-0000-000000000001';
select is((select count(*)::int from public.episode_comments_waiting()), 0, 'one just written is the app''s to ask for');
update public.episode_comments set created_at = now() - interval '2 minutes' where state = 'working';
select results_eq($$ select * from public.episode_comments_waiting() $$, $$ values ('60000000-0000-0000-0000-000000000001'::uuid) $$, 'after a minute the tick finds it');
insert into ids select 'passed', public.pass_comment_to_agent((select id from ids where name = 'waiting'), '[{"type": "said_before", "from": "x", "text": ""}]');
select results_eq(
  $$ select author_user, author_name, passed_on from public.messages where id = (select id from ids where name = 'passed') $$,
  $$ values ('00000000-0000-0000-0000-00000000000b'::uuid, 'Ana María'::text, true) $$, 'it becomes its author''s message in the agent''s chat');
select is(public.pass_comment_to_agent((select id from ids where name = 'waiting'), '[{"type": "said_before"}]'), null, '... once');
delete from public.push_outbox;
insert into public.messages (id, thread_id, org_id, author_kind, author_agent, author_name, parts, state, reply_to)
select '70000000-0000-0000-0000-000000000001', m.thread_id, m.org_id, 'agent', '30000000-0000-0000-0000-000000000002', 'Legal', '[]', 'working', m.id
from public.messages m where m.id = (select id from ids where name = 'passed');
select is((select state from public.episode_comments where id = (select id from ids where name = 'waiting')), 'working', 'while it writes, the comment waits');
update public.messages set state = 'done', finished_at = now(), parts = jsonb_build_array(jsonb_build_object('type', 'text', 'text', E'Largo.\n\n<corto>Sale del informe.</corto>'))
where id = '70000000-0000-0000-0000-000000000001';
select results_eq(
  $$ select state, body, answer from public.episode_comments where id = (select id from ids where name = 'waiting') $$,
  $$ values ('done'::text, 'Sale del informe.'::text, '70000000-0000-0000-0000-000000000001'::uuid) $$, 'its short version is the answer');
select results_eq(
  $$ select user_id, body, data->>'route' like '%&comentario=' || (select id from ids where name = 'waiting') from public.push_outbox $$,
  $$ values ('00000000-0000-0000-0000-00000000000b'::uuid, 'Te ha contestado en un comentario'::text, true) $$, 'one push, which opens the comment');
insert into public.messages (thread_id, org_id, author_kind, author_agent, author_name, parts, state, reply_to, finished_at)
select m.thread_id, m.org_id, 'agent', '30000000-0000-0000-0000-000000000002', 'Legal', '[{"type": "text", "text": "Ya está revisado."}]', 'done', m.id, now()
from public.messages m where m.id = (select id from ids where name = 'passed');
select is((select body from public.episode_comments where id = (select id from ids where name = 'waiting')), 'Ya está revisado.', 'a later report replaces it');

-- One a day late is given up; one deleted before it was asked is not asked.
insert into public.episode_comments (org_id, episode_id, author_kind, author_agent, author_name, parent_id, answers, state, created_at) values
  ('10000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001', 'agent', '30000000-0000-0000-0000-000000000001', 'Productor', '60000000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000002', 'working', now() - interval '2 days'),
  ('10000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001', 'agent', '30000000-0000-0000-0000-000000000001', 'Productor', '60000000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000003', 'working', now() - interval '1 hour');
set local role authenticated;
select lives_ok($$ select public.delete_episode_comment('60000000-0000-0000-0000-000000000003') $$, 'its author deletes a comment');
reset role;
select results_eq($$ select body, deleted_at is not null from public.episode_comments where id = '60000000-0000-0000-0000-000000000003' $$, $$ values (''::text, true) $$, '... and its words are gone');
select is((select count(*)::int from public.episode_comments_waiting()), 0, 'nothing waits then');
select is((select state from public.episode_comments where answers = '60000000-0000-0000-0000-000000000002'), 'failed', 'a day late is given up');
select is((select state from public.episode_comments where answers = '60000000-0000-0000-0000-000000000003' ), 'failed', 'a deleted comment asks nobody');

delete from public.episodes where id = '50000000-0000-0000-0000-000000000001';
select is((select count(*)::int from public.episode_comments), 0, 'an episode deleted takes its comments');

reset role;
select results_eq($$ select who, name, stays from public.names_kept() where tbl = 'episode_comments' $$,
  $$ values ('author_user', 'author_name', false) $$, 'whoever deletes their account no longer signs their comments');

select * from finish();
rollback;
