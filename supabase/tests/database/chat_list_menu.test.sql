-- Holding a chat in Equipo (20261212900000_chat_list_menu.sql): pin, silence and mark unread, each one person's
-- own, in their own organisations. Three pins at most; a silenced chat queues no push until its end; the unread
-- mark lasts until the chat is opened or read.
begin;
select plan(47);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'bea@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'ola@example.com');

insert into public.organizations (id, slug, name) values
  ('10000000-0000-0000-0000-000000000001', 'panaderia', 'Panadería'),
  ('10000000-0000-0000-0000-000000000002', 'taller', 'Taller');

insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'member', 'Bea'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000c', 'owner', 'Ola');

insert into public.agents (id, org_id, name, ghost, department, member_default, is_main) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Secretaría', 'secretaria', 'direccion', 'talk', true);
insert into public.agents (id, org_id, name, ghost, department, member_default) values
  ('20000000-0000-0000-0000-000000000007', '10000000-0000-0000-0000-000000000001', 'Ventas', 'base', 'marketing', 'talk'),
  ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'Redes', 'redes', 'marketing', 'talk'),
  ('20000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', 'Cuentas', 'finanzas', 'finanzas', 'none'),
  ('20000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000002', 'Taller', 'secretaria', 'direccion', 'talk'),
  ('20000000-0000-0000-0000-000000000005', '10000000-0000-0000-0000-000000000001', 'Producto', 'productor', 'marketing', 'talk'),
  ('20000000-0000-0000-0000-000000000006', '10000000-0000-0000-0000-000000000001', 'Legal', 'base', 'legal', 'talk');

insert into public.device_tokens (user_id, token, platform, bundle_id, time_zone) values
  ('00000000-0000-0000-0000-00000000000a', 'tok-ana', 'android', 'ai.ghostaff.app.dev', 'Europe/Madrid'),
  ('00000000-0000-0000-0000-00000000000b', 'tok-bea', 'android', 'ai.ghostaff.app.dev', 'Europe/Madrid');

create temporary table ids (name text primary key, id uuid) on commit drop;
grant all on ids to authenticated, service_role;
insert into ids select 'general', id from public.threads where org_id = '10000000-0000-0000-0000-000000000001' and kind = 'general';

-- An agent's finished answer to Bea's first message in a thread; returns how many pushes it queued for her.
-- An answer to her, so it reaches her whichever rule says who else hears an agent.
create function pg_temp.reply(thread uuid, agent uuid) returns bigint language plpgsql as $$
declare
  mid uuid := gen_random_uuid();
begin
  insert into public.messages (id, thread_id, org_id, author_kind, author_agent, author_name, parts, state, reply_to)
  values (mid, thread, '10000000-0000-0000-0000-000000000001', 'agent', agent, 'Agente', '[]', 'done',
          (select q.id from public.messages q where q.thread_id = thread and q.author_kind = 'person' order by q.created_at limit 1));
  return (select count(*) from public.push_outbox o where o.message_id = mid and o.user_id = '00000000-0000-0000-0000-00000000000b');
end;
$$;

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
-- Bea writes to Redes: she follows its chat.
insert into ids select 'redes', thread_id from public.chat_with('20000000-0000-0000-0000-000000000002', 'Hola');

-- Pins.
select lives_ok($$ select public.set_chat_pinned('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', true) $$,
  'a member pins an agent''s chat');
select lives_ok($$ select public.set_chat_pinned('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', true) $$,
  '... twice, harmlessly');
select public.set_chat_pinned('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000005', true);
select public.set_chat_pinned('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000007', true);
select results_eq($$ select agent_id from public.chat_marks where pinned_at is not null order by pinned_at $$,
  $$ values ('20000000-0000-0000-0000-000000000002'::uuid), ('20000000-0000-0000-0000-000000000005'::uuid), ('20000000-0000-0000-0000-000000000007'::uuid) $$,
  '... three, kept in the order pinned (pinning again kept the first time)');
select throws_ok($$ select public.set_chat_pinned('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000006', true) $$,
  '54000', 'three pinned chats at most', 'a fourth is refused');
select public.set_chat_pinned('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000005', false);
select lives_ok($$ select public.set_chat_pinned('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000006', true) $$,
  '... until one is unpinned');
select results_eq($$ select agent_id from public.chat_marks where pinned_at is not null order by pinned_at $$,
  $$ values ('20000000-0000-0000-0000-000000000002'::uuid), ('20000000-0000-0000-0000-000000000007'::uuid), ('20000000-0000-0000-0000-000000000006'::uuid) $$,
  '... and the new one goes last');
select lives_ok($$ select public.set_chat_pinned('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', false) $$,
  'the main agent''s chat may be pinned and unpinned like any other: Equipo''s order no longer keeps it first');
select throws_ok($$ select public.set_chat_pinned('10000000-0000-0000-0000-000000000001', null, true) $$,
  '22023', null, 'General is never pinned: it is always first');
select throws_ok($$ select public.set_chat_pinned('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', null) $$,
  '22023', null, 'pinned or not must be said');
select throws_ok($$ insert into public.chat_marks (user_id, org_id, agent_id, unread) values ('00000000-0000-0000-0000-00000000000b', '10000000-0000-0000-0000-000000000001', null, true) $$,
  '42501', null, 'the table is written only through the functions');

-- Another organisation, an agent she can't see.
select throws_ok($$ select public.set_chat_pinned('10000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000004', true) $$,
  '42501', null, 'not in an organisation she isn''t a member of');
select throws_ok($$ select public.set_chat_pinned('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000004', true) $$,
  '42501', null, 'nor with another organisation''s agent');
select throws_ok($$ select public.set_chat_pinned('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000003', true) $$,
  '42501', null, 'nor with an agent she has none on');
select throws_ok($$ select public.set_chat_muted('10000000-0000-0000-0000-000000000002', null, 'always') $$,
  '42501', null, 'nor silences another organisation''s General');
select throws_ok($$ select public.set_chat_muted('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000003', 'always') $$,
  '42501', null, '... nor the chat of an agent she has none on');
select throws_ok($$ select public.set_chat_unread('10000000-0000-0000-0000-000000000002', null, true) $$,
  '42501', null, '... nor marks another organisation''s chat unread');

-- Others read nothing and change nothing of hers.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select is((select count(*) from public.chat_marks), 0::bigint, 'another member of the same company doesn''t read her marks');
select lives_ok($$ select public.set_chat_pinned('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000005', true) $$,
  '... and pins for herself, apart: Bea''s three don''t count');
select public.set_chat_pinned('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', false);
reset role;
select is((select count(*) from public.chat_marks where user_id = '00000000-0000-0000-0000-00000000000b' and pinned_at is not null), 3::bigint,
  '... and unpinning Redes for herself leaves Bea''s pin');
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select is((select count(*) from public.chat_marks), 0::bigint, '... nor another organisation''s member');
select is((select count(*) from public.push_mutes), 0::bigint, '... nor her silences');
select throws_ok($$ select public.set_chat_unread('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', false) $$,
  '42501', null, '... who cannot change anything in it either');
set local request.jwt.claims = '{"role": "authenticated"}';
select throws_ok($$ select public.set_chat_pinned('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', true) $$,
  '42501', null, 'without signing in, nothing is pinned');

-- Silence.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select throws_ok($$ select public.set_chat_muted('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', 'month') $$,
  '22023', null, 'an unknown length is refused');
select throws_ok($$ select public.set_push_switch('10000000-0000-0000-0000-000000000001', null, 'chat', false) $$,
  '22023', null, 'a chat''s silence goes only through set_chat_muted');
reset role;
select is(pg_temp.reply((select id from ids where name = 'redes'), '20000000-0000-0000-0000-000000000002'), 1::bigint,
  'Redes'' reply reaches her');
set local role authenticated;
select public.set_chat_muted('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', 'eight_hours');
select ok((select until between now() + interval '8 hours' - interval '1 minute' and now() + interval '8 hours' from public.push_mutes where kind = 'chat'),
  '8 hours ends 8 hours from now');
reset role;
select is(pg_temp.reply((select id from ids where name = 'redes'), '20000000-0000-0000-0000-000000000002'), 0::bigint,
  'silenced, Redes'' reply queues nothing for her');
set local role authenticated;
select public.set_chat_muted('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', 'week');
select ok((select until > now() + interval '6 days' from public.push_mutes where kind = 'chat'), 'a week replaces it, one row');
select public.set_chat_muted('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', 'always');
select results_eq($$ select agent_id, kind, until from public.push_mutes $$,
  $$ values ('20000000-0000-0000-0000-000000000002'::uuid, 'chat', null::timestamptz) $$,
  '«Siempre» has no end');
-- Its end passed.
reset role;
update public.push_mutes set until = now() - interval '1 minute' where kind = 'chat';
select is(pg_temp.reply((select id from ids where name = 'redes'), '20000000-0000-0000-0000-000000000002'), 1::bigint,
  'once its end passes, the replies reach her again');
update public.push_mutes set until = null where kind = 'chat';
set local role authenticated;
select public.set_chat_muted('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', null);
select is((select count(*) from public.push_mutes), 0::bigint, '«Quitar silencio» takes it away');
reset role;
select is(pg_temp.reply((select id from ids where name = 'redes'), '20000000-0000-0000-0000-000000000002'), 1::bigint,
  '... and the replies reach her');

-- General's silence is General's only.
set local role authenticated;
select public.set_chat_muted('10000000-0000-0000-0000-000000000001', null, 'always');
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
insert into ids select 'g1', id from public.post_message((select id from ids where name = 'general'), 'Mañana abrimos a las 7');
reset role;
select is((select count(*) from public.push_outbox where message_id = (select id from ids where name = 'g1') and user_id = '00000000-0000-0000-0000-00000000000b'),
  0::bigint, 'General silenced: Ana''s message doesn''t reach Bea');
select is(pg_temp.reply((select id from ids where name = 'redes'), '20000000-0000-0000-0000-000000000002'), 1::bigint,
  '... and an agent''s chat still does');
set local role service_role;
select ok(public.wants_push('00000000-0000-0000-0000-00000000000b', '10000000-0000-0000-0000-000000000001', null, 'daily'),
  '... and so does her daily summary');
select ok(public.wants_push('00000000-0000-0000-0000-00000000000b', '10000000-0000-0000-0000-000000000001', null, 'reply'),
  '... and a reply in a draft, which has no agent either');

-- The unread mark.
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select public.set_chat_unread('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', true);
select public.set_chat_unread('10000000-0000-0000-0000-000000000001', null, true);
select results_eq($$ select agent_id from public.chat_marks where unread order by agent_id nulls first $$,
  $$ values (null::uuid), ('20000000-0000-0000-0000-000000000002'::uuid) $$,
  'she marks Redes and General unread');
select lives_ok($$ select public.set_chat_unread('10000000-0000-0000-0000-000000000001', null, true) $$, 'General again, harmlessly');
select is((select count(*) from public.chat_marks where agent_id is null), 1::bigint, '... still one row for General: nulls are not distinct');
select throws_ok($$ select public.set_chat_unread('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000005', true) $$,
  'P0002', null, 'a chat nobody has written in has no thread to open, so it can''t be marked unread');
-- Ana marks General unread for herself too.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select public.set_chat_unread('10000000-0000-0000-0000-000000000001', null, true);
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select public.mark_thread_read((select id from ids where name = 'redes'));
select results_eq($$ select agent_id from public.chat_marks where unread $$,
  $$ values (null::uuid) $$, 'opening Redes clears its mark, and only its');
select public.set_chat_unread('10000000-0000-0000-0000-000000000001', null, false);
select is((select count(*) from public.chat_marks where unread), 0::bigint, '«Marcar como leído» clears General''s');
select ok((select read_at > now() - interval '1 minute' from public.thread_reads where thread_id = (select id from ids where name = 'general')),
  '... and reads it up to now, as opening it does');
select public.mark_thread_read((select id from ids where name = 'general'));
reset role;
select is((select count(*) from public.chat_marks where agent_id is null and unread and user_id = '00000000-0000-0000-0000-00000000000a'), 1::bigint,
  'Ana''s own «no leído» on General survives Bea reading it');
set local role authenticated;
select is((select count(*) from public.chat_marks where pinned_at is not null), 3::bigint, 'her pins stayed through it all');

-- An agent removed takes its marks.
reset role;
delete from public.agents where id = '20000000-0000-0000-0000-000000000002';
select is((select count(*) from public.chat_marks where agent_id = '20000000-0000-0000-0000-000000000002'), 0::bigint,
  'an agent removed takes its marks with it');

select * from finish();
rollback;
