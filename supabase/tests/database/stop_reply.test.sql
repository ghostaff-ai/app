-- Stopping an agent mid-answer (20261212800000_stop_reply.sql): whoever may write in the chat ends
-- the reply at once, with the words it had, and frees the chat; nobody who only reads, nobody of
-- another organisation; a reply a run writes is left to the run, but not a routine the chat answers;
-- a proposal waiting in a stopped reply is rejected, and none can be added; a stopped reply tells nobody.
begin;
select plan(21);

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
-- Bea only reads Finanzas; Ana, who made it, hears its replies on her phone.
insert into public.agents (id, org_id, name, ghost, department, member_default, created_by) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Finanzas', 'finanzas', 'finanzas', 'read', '00000000-0000-0000-0000-00000000000a');
insert into public.device_tokens (user_id, token, platform, bundle_id, time_zone) values
  ('00000000-0000-0000-0000-00000000000a', 'tok-ana', 'android', 'ai.ghostaff.app.dev', 'Europe/Madrid');
insert into public.threads (id, org_id, agent_id, title, kind) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'Finanzas', 'agent');

-- A reply Finanzas is writing now, a few words in.
create function pg_temp.writing(thread uuid default '30000000-0000-0000-0000-000000000001') returns uuid language plpgsql as $$
declare
  mid uuid := gen_random_uuid();
begin
  -- It needs whoever follows Finanzas (agent_ping_levels): a reply that tells someone when it ends.
  insert into public.messages (id, thread_id, org_id, author_kind, author_agent, author_name, parts, state, steps, ping)
  values (mid, thread, '10000000-0000-0000-0000-000000000001', 'agent', '20000000-0000-0000-0000-000000000001', 'Finanzas',
          '[{"type": "text", "text": "Este mes vamos"}]', 'working', '["Leyendo la conversación", "Escribiendo"]', 'te_necesita');
  return mid;
end;
$$;
grant execute on function pg_temp.writing(uuid) to authenticated;

create temporary table ids (name text primary key, id uuid) on commit drop;
grant all on ids to authenticated;
insert into ids values ('reply', pg_temp.writing());
-- The agent had proposed something in it, waiting for an owner.
insert into public.agent_actions (org_id, thread_id, message_id, agent_id, tool, input, label) values
  ('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', (select id from ids where name = 'reply'),
   '20000000-0000-0000-0000-000000000001', 'instagram_publish', '{}', 'Publicar en Instagram');
insert into ids select 'general', id from public.threads where org_id = '10000000-0000-0000-0000-000000000001' and kind = 'general';

set local role authenticated;

-- Someone who only reads the agent's chat, and another organisation's owner: refused, the reply untouched.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select throws_ok($$ select public.stop_reply((select id from ids where name = 'reply')) $$, '42501', null, 'a member who only reads the chat cannot stop its reply');
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select throws_ok($$ select public.stop_reply((select id from ids where name = 'reply')) $$, '42501', null, 'another organisation''s member cannot stop it');
select throws_ok($$ select public.stop_reply(gen_random_uuid()) $$, 'P0002', null, 'a message that does not exist is not found');
reset role;
select is((select state from public.messages where id = (select id from ids where name = 'reply')), 'working', '... and the reply goes on');
set local role authenticated;

-- Ana, who talks to Finanzas, stops it.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select is(
  (select state || ':' || (stopped_at is not null) || ':' || (finished_at is not null) || ':' || (parts->0->>'text')
   from public.stop_reply((select id from ids where name = 'reply'))),
  'done:true:true:Este mes vamos',
  'whoever may write in the chat stops the reply: it ends at once, marked stopped, with the words it had');
select is((select stopped_at is not null from public.messages where id = (select id from ids where name = 'reply')), true, '... as the database keeps it');
select is(
  (select stopped_at from public.stop_reply((select id from ids where name = 'reply'))),
  (select stopped_at from public.messages where id = (select id from ids where name = 'reply')),
  'stopping it again changes nothing');
reset role;
select is((select count(*) from public.push_outbox where message_id = (select id from ids where name = 'reply')), 0::bigint, 'a stopped reply tells nobody «te ha contestado»');
select is((select status from public.agent_actions where message_id = (select id from ids where name = 'reply')), 'rejected', 'a proposal waiting in it is rejected: its card would never be seen');
select throws_ok(
  $$ insert into public.agent_actions (org_id, thread_id, message_id, agent_id, tool, input, label) values
     ('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', (select id from ids where name = 'reply'),
      '20000000-0000-0000-0000-000000000001', 'instagram_publish', '{}', 'Publicar otra vez') $$,
  '55000', 'that reply was stopped', '... and the engine cannot add one to it afterwards');
select lives_ok($$ select pg_temp.writing() $$, 'the chat is free: the next reply can start');
select is(
  (select count(*) from public.messages where thread_id = '30000000-0000-0000-0000-000000000001' and state = 'working' and stopped_at is null),
  1::bigint, '... and that one is being written');
-- The control: a reply that ends by itself tells Ana.
update public.messages set state = 'done', finished_at = now() where thread_id = '30000000-0000-0000-0000-000000000001' and state = 'working';
select is((select count(*) from public.push_outbox where org_id = '10000000-0000-0000-0000-000000000001'), 1::bigint, '... while a reply that ends by itself still tells its person');

-- A paused reply (every account at its limit) is stopped too, and waits no more.
insert into ids values ('paused', pg_temp.writing());
update public.messages set retry_at = now() + interval '1 hour' where id = (select id from ids where name = 'paused');
set local role authenticated;
select is((select retry_at from public.stop_reply((select id from ids where name = 'paused'))), null, 'a paused reply stops and is not retried');

-- Only an agent's reply; one a run writes is left to the run.
reset role;
insert into ids values ('run', pg_temp.writing());
insert into public.agent_runs (org_id, agent_id, origin, message_id) values
  ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'person', (select id from ids where name = 'run'));
set local role authenticated;
select throws_ok($$ select public.stop_reply((select id from ids where name = 'run')) $$, '55000', 'a run is writing this reply', 'a reply an Órdago job writes is not stopped here');
reset role;
update public.agent_runs set origin = 'routine', nonce_hash = repeat('a', 64) where message_id = (select id from ids where name = 'run');
set local role authenticated;
select throws_ok($$ select public.stop_reply((select id from ids where name = 'run')) $$, '55000', 'a run is writing this reply', '... nor a routine our runner writes (launched with a nonce)');
-- A routine the engine answers as a chat turn keeps a run row on its message, with no nonce: it stops.
reset role;
update public.agent_runs set nonce_hash = null where message_id = (select id from ids where name = 'run');
set local role authenticated;
select is((select stopped_at is not null from public.stop_reply((select id from ids where name = 'run'))), true, 'a routine answered as a chat turn stops like any reply');
insert into ids select 'person', id from public.post_message('30000000-0000-0000-0000-000000000001', 'Para');
select throws_ok($$ select public.stop_reply((select id from ids where name = 'person')) $$, '22023', null, 'a person''s message is not a reply to stop');

-- In General every member writes, so every member may stop an agent answering there.
reset role;
update public.agent_runs set state = 'done';
update public.messages set state = 'done' where state = 'working';
insert into ids values ('general_reply', pg_temp.writing((select id from ids where name = 'general')));
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select is((select stopped_at is not null from public.stop_reply((select id from ids where name = 'general_reply'))), true, 'a member stops an agent''s reply in General');

reset role;
set local role anon;
select throws_ok($$ select public.stop_reply((select id from ids where name = 'reply')) $$, '42501', null, 'nobody signed out may stop a reply');
reset role;
select is((select count(*) from public.messages where stopped_at is not null and author_kind <> 'agent'), 0::bigint, 'only agents'' replies are ever marked stopped');

select * from finish();
rollback;
