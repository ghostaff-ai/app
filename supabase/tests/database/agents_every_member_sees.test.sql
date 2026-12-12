-- What the main agent reads when it proposes on its own (20261213100000_agents_every_member_sees.sql):
-- only the agents every member who is not an owner may see, and only the engine asks.
begin;
select plan(6);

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

insert into public.agents (id, org_id, name, ghost, department, member_default) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Redes', 'redes', 'marketing', 'read'),
  ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'Cuentas', 'finanzas', 'finanzas', 'none'),
  ('20000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', 'Legal', 'base', 'legal', 'read'),
  ('20000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000001', 'Ventas', 'base', 'marketing', 'none'),
  ('20000000-0000-0000-0000-000000000005', '10000000-0000-0000-0000-000000000002', 'Taller', 'base', 'direccion', 'talk');

-- Bea is kept from Legal by name, and let into Ventas by name.
insert into public.agent_access (agent_id, user_id, org_id, level) values
  ('20000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-00000000000b', '10000000-0000-0000-0000-000000000001', 'none'),
  ('20000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-00000000000b', '10000000-0000-0000-0000-000000000001', 'read');

set local role service_role;
select is(
  (select array_agg(s order by s) from public.agents_every_member_sees('10000000-0000-0000-0000-000000000001') s),
  array['20000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000004']::uuid[],
  'every member sees an agent open to members and one opened to each by name; not one closed by default or to one of them');
select is(
  (select array_agg(s order by s) from public.agents_every_member_sees('10000000-0000-0000-0000-000000000002') s),
  array['20000000-0000-0000-0000-000000000005']::uuid[],
  'an organisation of owners only sees all of its agents, and only its own');

reset role;
delete from public.memberships where user_id = '00000000-0000-0000-0000-00000000000b';
set local role service_role;
select is(
  (select count(*)::int from public.agents_every_member_sees('10000000-0000-0000-0000-000000000001')),
  4, 'once the only member leaves, the owners see every agent');

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select throws_ok($$ select * from public.agents_every_member_sees('10000000-0000-0000-0000-000000000001') $$, '42501', null,
  'an owner of the organisation may not call it: it is the engine''s');
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select throws_ok($$ select * from public.agents_every_member_sees('10000000-0000-0000-0000-000000000001') $$, '42501', null,
  'nor a member of another organisation');
set local role anon;
select throws_ok($$ select * from public.agents_every_member_sees('10000000-0000-0000-0000-000000000001') $$, '42501', null,
  'nor anyone signed out');

select * from finish();
rollback;
