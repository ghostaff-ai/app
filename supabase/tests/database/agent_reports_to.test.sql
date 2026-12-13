-- Who each agent answers to (20261212300000_agent_reports_to.sql): one member of its organisation,
-- whoever made it unless an owner picks someone else; only that organisation's owners change it; that
-- person hears what the agent says in its chat without ever having opened it; and they stop being it
-- when they leave.
begin;
select plan(17);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'bea@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'ola@example.com'),
  ('00000000-0000-0000-0000-00000000000d', 'dani@example.com');

insert into public.organizations (id, slug, name) values
  ('10000000-0000-0000-0000-000000000001', 'panaderia', 'Panadería'),
  ('10000000-0000-0000-0000-000000000002', 'taller', 'Taller');

insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'member', 'Bea'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000d', 'member', 'Dani'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000c', 'owner', 'Ola');

insert into public.agents (id, org_id, name, ghost, department, member_default, created_by) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Redes', 'redes', 'marketing', 'read', '00000000-0000-0000-0000-00000000000a'),
  ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002', 'Taller', 'base', 'direccion', 'talk', '00000000-0000-0000-0000-00000000000c'),
  -- Made by someone of another organisation (our CLI, say): nobody by default.
  ('20000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', 'Cuentas', 'finanzas', 'finanzas', 'none', '00000000-0000-0000-0000-00000000000c');

insert into public.device_tokens (user_id, token, platform, bundle_id, time_zone) values
  ('00000000-0000-0000-0000-00000000000b', 'tok-bea', 'android', 'ai.ghostaff.app.dev', 'Europe/Madrid'),
  ('00000000-0000-0000-0000-00000000000d', 'tok-dani', 'android', 'ai.ghostaff.app.dev', 'Europe/Madrid');

insert into public.threads (id, org_id, agent_id, title, kind) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'Redes', 'agent');

-- An agent's finished message in Redes' chat; returns who it queued a push for.
create function pg_temp.told() returns uuid[] language plpgsql as $$
declare
  mid uuid := gen_random_uuid();
begin
  -- It needs someone (agent_ping_levels): what reaches whoever the agent answers to.
  insert into public.messages (id, thread_id, org_id, author_kind, author_agent, author_name, parts, state, ping)
  values (mid, '30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'agent',
          '20000000-0000-0000-0000-000000000001', 'Redes', '[]', 'done', 'te_necesita');
  return (select coalesce(array_agg(o.user_id order by o.user_id), '{}') from public.push_outbox o where o.message_id = mid);
end;
$$;

select is((select reports_to from public.agents where id = '20000000-0000-0000-0000-000000000001'),
  '00000000-0000-0000-0000-00000000000a'::uuid, 'a new agent answers to whoever made it');
select is((select reports_to from public.agents where id = '20000000-0000-0000-0000-000000000003'),
  null, '... only when that person is a member of its organisation');
select is(pg_temp.told(), '{}'::uuid[], 'nobody who never opened the chat is told, while it answers to someone without a phone');

set local role authenticated;

-- Ana, owner of the bakery.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select lives_ok($$ select public.set_agent_reports_to('20000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b') $$,
  'an owner makes a member the one it answers to');
select is((select reports_to from public.agents where id = '20000000-0000-0000-0000-000000000001'),
  '00000000-0000-0000-0000-00000000000b'::uuid, '... and it is stored');
select throws_ok($$ select public.set_agent_reports_to('20000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000c') $$,
  '22023', 'that person is not a member of this organisation', 'never someone of another organisation');
select throws_ok($$ select public.set_agent_reports_to('20000000-0000-0000-0000-000000000001', null) $$,
  '22023', null, 'always someone');
select throws_ok($$ select public.set_agent_reports_to('20000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-00000000000b') $$,
  '22023', null, 'never someone who cannot see the agent');
select throws_ok($$ select public.set_agent_reports_to('20000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000a') $$,
  '42501', null, 'an owner cannot touch another organisation''s agent');
select throws_ok($$ select public.set_agent_access('20000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'none') $$,
  '22023', null, 'the agent cannot be hidden from the person it answers to');
select lives_ok($$ select public.set_agent_access('20000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000d', 'none') $$,
  '... but from anyone else, as before');

-- Bea, a member.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select throws_ok($$ select public.set_agent_reports_to('20000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b') $$,
  '42501', null, 'a member cannot choose');
select throws_ok($$ update public.agents set reports_to = '00000000-0000-0000-0000-00000000000b' $$,
  '42501', null, 'nobody writes the table directly');

reset role;

select is(pg_temp.told(), array['00000000-0000-0000-0000-00000000000b'::uuid],
  'what the agent says reaches the person it answers to, who never opened its chat, and nobody else');

insert into public.push_mutes (user_id, org_id, agent_id, kind)
values ('00000000-0000-0000-0000-00000000000b', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'reply');
select is(pg_temp.told(), '{}'::uuid[], '... unless they switched its replies off');

delete from public.memberships where user_id = '00000000-0000-0000-0000-00000000000b';
select is((select reports_to from public.agents where id = '20000000-0000-0000-0000-000000000001'),
  null, 'someone who leaves stops being who it answers to');
select is((select reports_to from public.agents where id = '20000000-0000-0000-0000-000000000002'),
  '00000000-0000-0000-0000-00000000000c'::uuid, '... and another organisation''s agents keep theirs');

select * from finish();
rollback;
