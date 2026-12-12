-- Who is in an agent's chat (20261212600000_agent_chat_members.sql): everyone who
-- may see the agent learns who reads and who writes there; nobody else learns anything.
begin;
select plan(6);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'bea@example.com'),
  ('00000000-0000-0000-0000-00000000000d', 'dani@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'carla@example.com');
insert into public.organizations (id, slug, name) values
  ('10000000-0000-0000-0000-000000000001', 'panaderia', 'Panadería'),
  ('10000000-0000-0000-0000-000000000002', 'taller', 'Taller');
insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'member', 'Bea'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000d', 'member', 'Dani'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000c', 'owner', 'Carla');
insert into public.agents (id, org_id, name, ghost, department, member_default) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Finanzas', 'finanzas', 'finanzas', 'read');
-- Bea talks to Finanzas; Dani doesn't see it.
insert into public.agent_access (agent_id, user_id, org_id, level, set_by) values
  ('20000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', '10000000-0000-0000-0000-000000000001', 'talk', '00000000-0000-0000-0000-00000000000a'),
  ('20000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000d', '10000000-0000-0000-0000-000000000001', 'none', '00000000-0000-0000-0000-00000000000a');

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select results_eq(
  $$ select display_name, role, level from public.agent_chat_members('20000000-0000-0000-0000-000000000001') $$,
  $$ values ('Ana', 'owner', 'talk'), ('Bea', 'member', 'talk') $$,
  'a member in the chat sees who is in it, owners first, and who has «Nada» is not'
);

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select is((select count(*) from public.agent_chat_members('20000000-0000-0000-0000-000000000001')), 2::bigint, 'the owner sees the same people');

reset role;
update public.agent_access set level = 'read' where user_id = '00000000-0000-0000-0000-00000000000b';
set local role authenticated;
select is(
  (select level from public.agent_chat_members('20000000-0000-0000-0000-000000000001') where display_name = 'Bea'),
  'read',
  'someone who only reads is listed as reading'
);

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000d", "role": "authenticated"}';
select is((select count(*) from public.agent_chat_members('20000000-0000-0000-0000-000000000001')), 0::bigint, 'a member who may not see the agent learns nothing');

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select is((select count(*) from public.agent_chat_members('20000000-0000-0000-0000-000000000001')), 0::bigint, 'another organisation''s member learns nothing');

reset role;
set local role anon;
select throws_ok(
  $$ select * from public.agent_chat_members('20000000-0000-0000-0000-000000000001') $$,
  '42501',
  null,
  'nobody signed out may ask'
);

select * from finish();
rollback;
