-- Importing a chat into General (20261213400000_chat_import.sql): only an owner of the organisation, each
-- message once, and as history: no push, no unread mark, no daily summary.
begin;
select plan(39);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'bea@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'carla@example.com');
insert into public.organizations (id, slug, name) values
  ('10000000-0000-0000-0000-000000000001', 'panaderia', 'Panadería'),
  ('10000000-0000-0000-0000-000000000002', 'floristeria', 'Floristería');
insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'member', 'Bea'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000c', 'owner', 'Carla');
-- Bea has a phone: whatever is news in General reaches it.
insert into public.device_tokens (user_id, token, platform, bundle_id, time_zone) values
  ('00000000-0000-0000-0000-00000000000b', 'bea', 'android', 'ai.ghostaff.app', 'Europe/Madrid');

create function pg_temp.item(key text, words text, author text default null, name text default 'Ana P.', said_at timestamptz default now() - interval '1 day')
returns jsonb language sql as $$
  select jsonb_build_object('key', key, 'at', said_at, 'author', author, 'name', name, 'text', words);
$$;

-- An owner -------------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';

select is(
  public.import_chat_messages('10000000-0000-0000-0000-000000000001', jsonb_build_array(
    pg_temp.item('telegram:77:1', '@Secretaría mira la harina', '00000000-0000-0000-0000-00000000000a', said_at => '2026-03-01T10:00:00Z'),
    pg_temp.item('telegram:77:2', 'Vale', said_at => '2026-03-01T10:01:00Z', name => 'Proveedor'))),
  2, 'an owner brings two messages');
select results_eq(
  $$ select import_key, author_user::text, author_name, created_at, parts->0->>'text' from public.messages order by import_key $$,
  $$ values ('telegram:77:1', '00000000-0000-0000-0000-00000000000a', 'Ana', '2026-03-01T10:00:00Z'::timestamptz, '@Secretaría mira la harina'),
            ('telegram:77:2', null, 'Proveedor', '2026-03-01T10:01:00Z'::timestamptz, 'Vale') $$,
  'with their dates, a member signing as in the organisation and a stranger with their own name');
select is((select t.kind from public.threads t join public.messages m on m.thread_id = t.id where m.import_key = 'telegram:77:1'), 'general', 'in General');

select is(
  public.import_chat_messages('10000000-0000-0000-0000-000000000001', jsonb_build_array(
    pg_temp.item('telegram:77:1', 'otra cosa', '00000000-0000-0000-0000-00000000000a'),
    pg_temp.item('telegram:77:2', 'otra cosa', '00000000-0000-0000-0000-00000000000b'),
    pg_temp.item('telegram:77:3', 'Nueva', '00000000-0000-0000-0000-00000000000b'))),
  1, 'again, only what was missing is new');
select results_eq(
  $$ select import_key, author_name, parts->0->>'text' from public.messages where import_key < 'telegram:77:3' order by import_key $$,
  $$ values ('telegram:77:1', 'Ana', '@Secretaría mira la harina'), ('telegram:77:2', 'Bea', 'Vale') $$,
  'what was in keeps its words, and is signed by whoever the sender is matched to now');

select results_eq(
  $$ select import_key, author_user::text, transcription from public.imported_messages('10000000-0000-0000-0000-000000000001', 'telegram:77:') $$,
  $$ values ('telegram:77:1', '00000000-0000-0000-0000-00000000000a', null::text),
            ('telegram:77:2', '00000000-0000-0000-0000-00000000000b', null),
            ('telegram:77:3', '00000000-0000-0000-0000-00000000000b', null) $$,
  'the owner sees what is in of that chat');
select is((select count(*) from public.imported_messages('10000000-0000-0000-0000-000000000001', 'telegram:7:')), 0::bigint, '... and not of another whose number starts the same');

select throws_ok(
  $$ select public.import_chat_messages('10000000-0000-0000-0000-000000000001', jsonb_build_array(pg_temp.item('telegram:77:4', 'x', '00000000-0000-0000-0000-00000000000c'))) $$,
  '22023', null, 'nobody outside the organisation signs');
select throws_ok(
  $$ select public.import_chat_messages('10000000-0000-0000-0000-000000000001', jsonb_build_array(pg_temp.item('telegram:77:4', 'x', name => ' '))) $$,
  '22023', null, 'nor nobody');
select throws_ok(
  $$ select public.import_chat_messages('10000000-0000-0000-0000-000000000001', jsonb_build_array(pg_temp.item('telegram:77:4', 'x', said_at => now() + interval '1 hour'))) $$,
  '22023', null, 'nor from the future');
select throws_ok(
  $$ select public.import_chat_messages('10000000-0000-0000-0000-000000000001', jsonb_build_array(pg_temp.item('telegram:77:4', ' '))) $$,
  '22023', null, 'nor without words');
select throws_ok(
  $$ select public.import_chat_messages('10000000-0000-0000-0000-000000000001', jsonb_build_array(pg_temp.item('telegram:77:4', repeat('x', 8001)))) $$,
  '22023', null, 'nor with more than a message holds');
select throws_ok(
  $$ select public.import_chat_messages('10000000-0000-0000-0000-000000000001', jsonb_build_array(pg_temp.item('lo que sea', 'x'))) $$,
  '23514', null, 'nor with a key that is none');
select throws_ok(
  $$ select public.import_chat_messages('10000000-0000-0000-0000-000000000001', jsonb_build_array(pg_temp.item(null, 'x'))) $$,
  '22023', null, 'nor without one');
select throws_ok(
  $$ select public.import_chat_messages('10000000-0000-0000-0000-000000000001', (select jsonb_agg(pg_temp.item('telegram:77:' || n, 'x')) from generate_series(100, 600) n)) $$,
  '22023', null, 'nor 501 at once');
select throws_ok($$ select public.import_chat_messages('10000000-0000-0000-0000-000000000001', null) $$, '22023', null, 'nor nothing');
select is(public.import_chat_messages('10000000-0000-0000-0000-000000000001', '[]'), 0, 'an empty batch is none');

select throws_ok(
  $$ select public.import_chat_messages('10000000-0000-0000-0000-000000000002', jsonb_build_array(pg_temp.item('telegram:77:1', 'x'))) $$,
  '42501', null, 'another organisation''s owner imports nothing here');
select throws_ok($$ select * from public.imported_messages('10000000-0000-0000-0000-000000000002', 'telegram:') $$, '42501', null, '... nor sees what was');
select throws_ok(
  $$ select public.put_imported_message('10000000-0000-0000-0000-000000000001', pg_temp.item('telegram:77:9', 'x'), gen_random_uuid(), '[]') $$,
  '42501', null, 'nobody writes one past the checks');
select throws_ok(
  $$ select public.import_voice_note('00000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-000000000001', pg_temp.item('telegram:77:9', ''), gen_random_uuid(), '{"type": "voice"}') $$,
  '42501', null, 'a voice note comes only through the engine');
select is((select unread from public.my_threads('10000000-0000-0000-0000-000000000001') where kind = 'general'), false, 'General is not unread for the owner');

-- A member who is no owner -----------------------------------------------------------------
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select throws_ok(
  $$ select public.import_chat_messages('10000000-0000-0000-0000-000000000001', jsonb_build_array(pg_temp.item('telegram:77:5', 'x'))) $$,
  '42501', null, 'a member who is no owner imports nothing');
select throws_ok($$ select * from public.imported_messages('10000000-0000-0000-0000-000000000001', 'telegram:') $$, '42501', null, '... nor sees what was');
select is((select count(*) from public.messages where import_key is not null), 3::bigint, '... but reads it in General');
select results_eq(
  $$ select unread, last_text from public.my_threads('10000000-0000-0000-0000-000000000001') where kind = 'general' $$,
  $$ values (false, 'Nueva') $$, '... which is not unread, though they never opened it');
reset role;

-- History, not news --------------------------------------------------------------------------
select is((select count(*) from public.push_outbox), 0::bigint, 'nobody''s phone rang');
select is((select count(*) from public.general_digests_due('2026-01-01', now())), 0::bigint, 'and no past day is summarised');
select is((select count(*) from jsonb_array_elements(public.usage_day('2026-03-01')->'counts') c where c->>'metric' in ('messages_person', 'people_writing')),
  0::bigint, 'nor counted as written in Ghostaff');

insert into public.messages (thread_id, org_id, author_kind, author_user, author_name, parts, created_at)
select t.id, t.org_id, 'person', '00000000-0000-0000-0000-00000000000a', 'Ana', '[{"type": "text", "text": "hoy"}]', now() - interval '3 days'
from public.threads t where t.org_id = '10000000-0000-0000-0000-000000000001' and t.kind = 'general';
select is((select count(*) from public.push_outbox where user_id = '00000000-0000-0000-0000-00000000000b'), 1::bigint, 'a message written here still does');
set local role authenticated;
select is((select unread from public.my_threads('10000000-0000-0000-0000-000000000001') where kind = 'general'), true,
  'and is unread, even under a later imported one');
reset role;
select is((select c->>'value' from jsonb_array_elements(public.usage_day(((now() - interval '3 days') at time zone 'Europe/Madrid')::date)->'counts') c
           where c->>'metric' = 'messages_person'), '1', 'which counts what was written here');

-- Looking for a person's @name in all that was imported took a second and a half per 20,000 messages.
update public.messages set parts = '[{"type": "text", "text": "nada"}]', author_user = null where import_key is not null;
set local role authenticated;
select is((select following from public.my_threads('10000000-0000-0000-0000-000000000001') where kind = 'general'), true,
  'General is everyone''s to follow, without reading it');
reset role;

-- The engine's voice notes ---------------------------------------------------------------------
select is(
  public.import_voice_note('00000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-000000000001',
    pg_temp.item('telegram:77:6', ''), '20000000-0000-0000-0000-000000000006', '{"type": "voice", "path": "p", "transcription": "pending"}'),
  '20000000-0000-0000-0000-000000000006'::uuid, 'the engine writes a voice note for an owner');
select is(
  public.import_voice_note('00000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-000000000001',
    pg_temp.item('telegram:77:6', ''), gen_random_uuid(), '{"type": "voice", "path": "otro", "transcription": "pending"}'),
  '20000000-0000-0000-0000-000000000006'::uuid, '... once');
select throws_ok(
  $$ select public.import_voice_note('00000000-0000-0000-0000-00000000000b', '10000000-0000-0000-0000-000000000001',
       pg_temp.item('telegram:77:7', ''), gen_random_uuid(), '{"type": "voice"}') $$,
  '42501', null, '... not for a member who is no owner');
select throws_ok(
  $$ select public.import_voice_note('00000000-0000-0000-0000-00000000000c', '10000000-0000-0000-0000-000000000001',
       pg_temp.item('telegram:77:7', ''), gen_random_uuid(), '{"type": "voice"}') $$,
  '42501', null, '... nor for another organisation''s');

select is(
  public.import_voice_note('00000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-000000000001',
    pg_temp.item('telegram:77:8', '') || '{"forwarded": "Reenviado de Molinos:"}', '20000000-0000-0000-0000-000000000008', '{"type": "voice", "path": "p"}'),
  '20000000-0000-0000-0000-000000000008'::uuid, 'a forwarded voice note comes in');
select is((select parts from public.messages where id = '20000000-0000-0000-0000-000000000008'),
  '[{"type": "text", "text": "Reenviado de Molinos:"}, {"type": "voice", "path": "p"}]'::jsonb, '... saying whose words it has');

select * from finish();
rollback;
