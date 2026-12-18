-- The chat policies read through readable_threads() (20261218300000_fast_chat_policies.sql): asked once per query,
-- not per row, with the same rule. Who reads what is covered by team_chat, chat_actions and conversation_visibility;
-- this covers the set itself, and that the policies keep using it.
begin;
select plan(7);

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
insert into public.threads (id, org_id, kind, agent_id, title) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'agent', '20000000-0000-0000-0000-000000000001', 'Finanzas');
insert into public.messages (thread_id, org_id, author_kind, author_agent, author_name, parts) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'agent', '20000000-0000-0000-0000-000000000001', 'Finanzas', '[{"type":"text","text":"Hola"}]');

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select ok(
  exists (select 1 from public.readable_threads() where id = '30000000-0000-0000-0000-000000000001'),
  'an owner may read the agent''s chat'
);
select is((select count(*) from public.messages where thread_id = '30000000-0000-0000-0000-000000000001'), 1::bigint, 'and its messages');

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select ok(
  not exists (select 1 from public.readable_threads() where id = '30000000-0000-0000-0000-000000000001'),
  'a member with «Nada» on the agent may not'
);
select is((select count(*) from public.messages where thread_id = '30000000-0000-0000-0000-000000000001'), 0::bigint, 'nor read its messages');

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select is(
  (select count(*) from public.readable_threads() where org_id = '10000000-0000-0000-0000-000000000001'),
  0::bigint,
  'another organisation''s member gets none of its chats'
);

reset role;
select is(
  (select count(*) from pg_policies
    where schemaname = 'public' and tablename in ('threads', 'messages', 'message_reactions', 'agent_actions')
      and cmd = 'SELECT' and qual like '%readable_threads()%'),
  4::bigint,
  'the four chat policies ask once per query, through readable_threads()'
);

set local role anon;
select throws_ok($$ select * from public.readable_threads() $$, '42501', null, 'nobody signed out may ask');

select * from finish();
rollback;
