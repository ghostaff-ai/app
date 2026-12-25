-- A chat read on one device takes its push off the person's other phones (20261225600000_push_clears.sql): a silent
-- `clear` is queued only when a push of that chat went out, once, and only for the person who read; it never passes
-- the push it takes away, nor takes one that is newer.
begin;
select plan(17);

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
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Secretaría', 'secretaria', 'direccion', 'talk');

create temporary table ids (name text primary key, id uuid) on commit drop;
grant all on ids to authenticated, service_role;

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select public.register_device('bea-vieja', 'android', null, 'ai.ghostaff.app.dev', 'Europe/Madrid');
select is((select clears from public.device_tokens where token = 'bea-vieja'), false, 'an app that says nothing does not take them');
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select public.register_device('ana-movil', 'android', null, 'ai.ghostaff.app.dev', 'Europe/Madrid', true);
select is((select clears from public.device_tokens where token = 'ana-movil'), true, 'one that says so does');
insert into ids select 'chat', thread_id from public.chat_with('20000000-0000-0000-0000-000000000001', '¿Qué tengo hoy?');
select is(public.mark_thread_read((select id from ids where name = 'chat')), false, 'with no push sent there is nothing to take away');
reset role;

-- An answer to Ana, sent to her phone.
create function pg_temp.answered(msg uuid) returns void language sql as $$
  insert into public.messages (id, thread_id, org_id, author_kind, author_agent, author_name, parts, state, finished_at, reply_to)
  select msg, i.id, '10000000-0000-0000-0000-000000000001', 'agent', '20000000-0000-0000-0000-000000000001', 'Secretaría',
         '[{"type":"text","text":"Nada"}]', 'done', clock_timestamp(),
         (select q.id from public.messages q where q.thread_id = i.id and q.author_user = '00000000-0000-0000-0000-00000000000a' limit 1)
  from ids i where i.name = 'chat'
$$;
select pg_temp.answered('40000000-0000-0000-0000-000000000001');
select is((select count(*) from public.claim_pushes(100) where message_id = '40000000-0000-0000-0000-000000000001'), 1::bigint, 'the answer is being sent');
-- One transaction has one now(): what came before is moved back.
update public.push_outbox set claimed_at = now() - interval '10 seconds' where kind = 'reply';

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select is(public.mark_thread_read((select id from ids where name = 'chat'), 'ana-movil'), false, 'read on her only phone: it took its own away');
select is(public.mark_thread_read((select id from ids where name = 'chat')), true, 'read on the computer while the push is on its way');
select is(public.mark_thread_read((select id from ids where name = 'chat')), false, '... and told once');
reset role;
select results_eq(
  $$ select user_id, data->>'thread' = thread_id::text, title || body, message_id from public.push_outbox where kind = 'clear' $$,
  $$ values ('00000000-0000-0000-0000-00000000000a'::uuid, true, '', null::uuid) $$, 'to her alone, naming the chat and nothing else');
select is((select count(*) from public.claim_pushes(100)), 0::bigint, 'it waits for the push it takes away');
update public.push_outbox set outcome = 'sent', sent_at = now() where kind = 'reply';
select is((select count(*) from public.claim_pushes(100) where kind = 'clear'), 1::bigint, '... and goes once that is out');
update public.push_outbox set outcome = 'sent', sent_at = now() where kind = 'clear';

-- Bea has only an app from before: nobody to tell.
insert into public.push_outbox (user_id, org_id, kind, thread_id, message_id, title, body, collapse_id, claimed_at, sent_at, outcome)
select '00000000-0000-0000-0000-00000000000b', org_id, kind, thread_id, message_id, title, body, collapse_id, claimed_at, sent_at, outcome
from public.push_outbox where kind = 'reply' and user_id = '00000000-0000-0000-0000-00000000000a';
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select is(public.mark_thread_read((select id from ids where name = 'chat')), false, 'an app that would draw it empty is never sent one');
reset role;

-- A second answer goes out, is read, and a third finishes before the clear leaves: the third takes its place.
update public.push_outbox set created_at = now() - interval '1 minute', claimed_at = now() - interval '1 minute';
select pg_temp.answered('40000000-0000-0000-0000-000000000002');
select is((select count(*) from public.claim_pushes(100) where message_id = '40000000-0000-0000-0000-000000000002'), 1::bigint, 'a second answer');
update public.push_outbox set claimed_at = now() - interval '10 seconds', outcome = 'sent', sent_at = now() where message_id = '40000000-0000-0000-0000-000000000002';
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select is(public.mark_thread_read((select id from ids where name = 'chat')), true, '... read, is taken away too');
reset role;
select pg_temp.answered('40000000-0000-0000-0000-000000000003');
select results_eq($$ select kind from public.claim_pushes(100) $$, $$ values ('reply') $$, 'a newer answer goes, and the reading is not sent after it');
select is((select count(*) from public.push_outbox where kind = 'clear' and outcome = 'stale'), 1::bigint, '... it is dropped');

-- Another organisation.
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select throws_ok($$ select public.mark_thread_read((select id from ids where name = 'chat')) $$, 'P0002', null, 'another organisation''s member is refused');
set local role anon;
select throws_ok($$ select public.mark_thread_read('30000000-0000-0000-0000-000000000001', null) $$, '42501', null, '... and nobody signed out may ask');

select * from finish();
rollback;
