-- Leaving an organisation (20261223600000_member_leaves.sql): only its owners remove someone or change a role, never
-- the last one; what was only theirs goes, what is the organisation's stays signed, what they kept going passes to an
-- owner, and their accounts are queued to be disconnected.
begin;
select plan(57);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'bea@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'cris@example.com'),
  ('00000000-0000-0000-0000-00000000000d', 'dani@example.com');
insert into public.profiles (user_id, full_name) values ('00000000-0000-0000-0000-00000000000b', 'Bea');

insert into public.organizations (id, slug, name) values
  ('10000000-0000-0000-0000-000000000001', 'panaderia', 'Panadería'),
  ('10000000-0000-0000-0000-000000000002', 'taller', 'Taller');
-- Ana owns Panadería, Bea and Cris are in it; Dani owns Taller, where Bea is too.
insert into public.memberships (org_id, user_id, role, display_name, created_at) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana', '2026-01-01'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'member', 'Bea', '2026-01-02'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000c', 'member', 'Cris', '2026-01-03'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000d', 'owner', 'Dani', '2026-01-01'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000b', 'member', 'Bea', '2026-01-02');

insert into public.agents (id, org_id, name, ghost, department, member_default, reports_to) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Correo', 'base', 'direccion', 'talk', '00000000-0000-0000-0000-00000000000b'),
  ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'Caja', 'base', 'direccion', 'read', '00000000-0000-0000-0000-00000000000a'),
  ('20000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000002', 'Taller', 'base', 'direccion', 'talk', '00000000-0000-0000-0000-00000000000b');
insert into public.agent_routines (id, org_id, agent_id, created_by, title, instruction, kind, hour) values
  ('50000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'Viernes', 'Resume', 'days', 9);
insert into public.threads (id, org_id, agent_id, title) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'Correo'),
  ('30000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000003', 'Taller');
insert into public.messages (id, thread_id, org_id, author_kind, author_user, author_agent, author_name, parts) values
  ('40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'person', '00000000-0000-0000-0000-00000000000b', null, 'Bea', '[{"type":"text","text":"hola"}]'),
  ('40000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'agent', null, '20000000-0000-0000-0000-000000000001', 'Correo',
   '[{"type":"text","text":"¿La creo?"},{"type":"action","actionId":"60000000-0000-0000-0000-000000000001","label":"x","preview":"y","status":"pending","decider":"requester","requestedBy":"00000000-0000-0000-0000-00000000000b"}]');
insert into public.agent_actions (id, org_id, thread_id, message_id, agent_id, tool, input, label, requested_by, decider) values
  ('60000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000002',
   '20000000-0000-0000-0000-000000000001', 'settings_create_routine', '{}', 'x', '00000000-0000-0000-0000-00000000000b', 'requester');

-- What is only Bea's, in both organisations.
insert into public.agent_access (agent_id, user_id, org_id, level) values
  ('20000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000b', '10000000-0000-0000-0000-000000000001', 'talk'),
  ('20000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-00000000000b', '10000000-0000-0000-0000-000000000002', 'read');
insert into public.thread_reads (thread_id, user_id, org_id) values
  ('30000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', '10000000-0000-0000-0000-000000000001'),
  ('30000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-00000000000b', '10000000-0000-0000-0000-000000000002');
insert into public.push_outbox (user_id, org_id, kind, title, body, data, collapse_id) values
  ('00000000-0000-0000-0000-00000000000b', '10000000-0000-0000-0000-000000000001', 'notice', 'x', 'x', '{}', 'uno'),
  ('00000000-0000-0000-0000-00000000000b', '10000000-0000-0000-0000-000000000002', 'notice', 'x', 'x', '{}', 'dos');
insert into public.channel_links (user_id, channel, external_id, space_id) values
  ('00000000-0000-0000-0000-00000000000b', 'whatsapp', '34600000000', '10000000-0000-0000-0000-000000000001');
insert into public.agent_runs (id, org_id, agent_id, origin, state) values
  ('70000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'person', 'running');
insert into public.browser_handoffs (id, org_id, agent_id, run_id, person_id, motivo, open_by) values
  ('80000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', '70000000-0000-0000-0000-000000000001',
   '00000000-0000-0000-0000-00000000000b', 'Un código', now() + interval '10 minutes');
insert into public.connections (id, org_id, kind, provider, method, hint, connected_by, connected_by_name, for_agents, agent_id) values
  ('90000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'account', 'google', 'oauth', 'bea@example.com', '00000000-0000-0000-0000-00000000000b', 'Bea', true, null),
  ('90000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'ai', 'anthropic', 'api_key', '…1234', '00000000-0000-0000-0000-00000000000b', 'Bea', true, null),
  ('90000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', 'ai', 'openai', 'api_key', '…5678', '00000000-0000-0000-0000-00000000000a', 'Ana', true, null),
  ('90000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000001', 'guided', 'xwordpress', 'guided', 'correo', '00000000-0000-0000-0000-00000000000b', 'Bea', true, '20000000-0000-0000-0000-000000000001'),
  ('90000000-0000-0000-0000-000000000005', '10000000-0000-0000-0000-000000000002', 'account', 'google', 'oauth', 'bea@example.com', '00000000-0000-0000-0000-00000000000b', 'Bea', true, null);

-- 1. Every table that is a person's in an organisation is either emptied when they leave or kept on purpose.
create function pg_temp.a_persons_here() returns setof text language sql as $$
  select distinct x.conrelid::regclass::text from pg_constraint x
  where x.contype = 'f' and x.confdeltype = 'c' and x.confrelid = 'auth.users'::regclass
    and exists (select 1 from pg_attribute a where a.attrelid = x.conrelid and a.attname = 'org_id' and not a.attisdropped)
$$;
create temp table kept (tbl text primary key, why text not null);
insert into kept values
  ('message_reports', 'what they told Ghostaff of an agent''s message: ours to look into, for 180 days or until they delete their account'),
  ('message_reactions', 'said in the chat, like a message'),
  ('lesson_reviews', 'what the agent learns from their words'),
  ('outside_tool_calls', 'what was done with the organisation''s accounts from outside'),
  ('browser_handoffs', 'what a run asked for; an open one is cancelled'),
  ('closing_members', 'filled only while it is closing, when nobody can be removed'),
  ('export_links', 'opens only while they are an owner (open_export_link)');
select is(
  array(select t from pg_temp.a_persons_here() t
        where t not in (select k.tbl from kept k)
          and strpos((select prosrc from pg_proc where proname = 'end_membership'), 'delete from public.' || t || ' ') = 0 order by 1),
  '{}'::text[], 'every table that is a person''s in an organisation is emptied by end_membership or kept on purpose');
select is(array(select k.tbl from kept k where k.tbl not in (select pg_temp.a_persons_here()) order by 1), '{}'::text[], 'nothing listed as kept is gone');

-- 2. Who may.
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select throws_ok($$ select public.remove_member('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b') $$, '42501', null, 'a member removes nobody');
select throws_ok($$ select public.set_member_role('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000c', 'owner') $$, '42501', null, 'a member doesn''t make themselves an owner');
select throws_ok($$ select public.end_membership('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000c') $$, '42501', null, 'the part without checks is nobody''s to call');
select throws_ok($$ select * from public.connection_exits_due(5) $$, '42501', null, 'the queue is the engine''s');
select throws_ok($$ select * from public.connection_exits $$, '42501', null, '... and so is its table');
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000d", "role": "authenticated"}';
select throws_ok($$ select public.remove_member('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b') $$, '42501', null, 'another organisation''s owner removes nobody here');
select throws_ok($$ select public.set_member_role('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'owner') $$, '42501', null, '... nor changes a role');
select throws_ok($$ select public.leave_organization('10000000-0000-0000-0000-000000000001') $$, '42501', null, 'nobody leaves where they are not');
select throws_ok($$ select public.remove_member('10000000-0000-0000-0000-0000000000ff', '00000000-0000-0000-0000-00000000000b') $$, '42501', null, 'an organisation that doesn''t exist reads the same');
select throws_ok($$ select public.leave_organization('10000000-0000-0000-0000-000000000002') $$, '55000', null, 'the only owner cannot leave');
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select throws_ok($$ select public.set_member_role('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'member') $$, '55000', null, 'the only owner cannot become a member');
select throws_ok($$ select public.remove_member('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a') $$, '22023', null, 'an owner removes others, not themselves');
select throws_ok($$ select public.remove_member('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000d') $$, 'P0002', null, 'not someone who isn''t in it');
select throws_ok($$ select public.remove_member('10000000-0000-0000-0000-000000000001', null) $$, 'P0002', null, 'nor nobody');
select throws_ok($$ select public.set_member_role('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'boss') $$, '22023', null, 'a role is owner or member');
select throws_ok($$ select public.set_member_role('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', null) $$, '22023', null, '... never nothing');

-- 3. Ana removes Bea.
select lives_ok($$ select public.remove_member('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b') $$, 'an owner removes a member');
reset role;
select is((select array_agg(org_id) from public.memberships where user_id = '00000000-0000-0000-0000-00000000000b'), array['10000000-0000-0000-0000-000000000002'::uuid], 'she is out of that one and still in the other');
select is((select count(*) from public.agent_access where user_id = '00000000-0000-0000-0000-00000000000b' and org_id = '10000000-0000-0000-0000-000000000001'), 0::bigint, 'her levels there are gone');
select is((select count(*) from public.agent_access where user_id = '00000000-0000-0000-0000-00000000000b'), 1::bigint, '... and only there');
select is((select array_agg(collapse_id) from public.push_outbox where user_id = '00000000-0000-0000-0000-00000000000b'), array['dos'], 'no notice of that organisation still waits for her phone');
select is((select array_agg(org_id) from public.thread_reads where user_id = '00000000-0000-0000-0000-00000000000b'), array['10000000-0000-0000-0000-000000000002'::uuid], '... nor follows its chats');
select is((select space_id from public.channel_links where user_id = '00000000-0000-0000-0000-00000000000b'), null, 'what she sends by WhatsApp no longer goes there');
select results_eq($$ select author_name, author_user from public.messages where id = '40000000-0000-0000-0000-000000000001' $$, $$ values ('Bea', '00000000-0000-0000-0000-00000000000b'::uuid) $$, 'what she wrote stays, signed');
select is((select reports_to from public.agents where id = '20000000-0000-0000-0000-000000000001'), '00000000-0000-0000-0000-00000000000a'::uuid, 'the agent that answered to her answers to whoever removed her');
select is((select reports_to from public.agents where id = '20000000-0000-0000-0000-000000000003'), '00000000-0000-0000-0000-00000000000b'::uuid, '... and the other organisation''s still to her');
select is((select created_by from public.agent_routines where id = '50000000-0000-0000-0000-000000000001'), '00000000-0000-0000-0000-00000000000a'::uuid, 'her routine goes on, as the owner''s');
select is((select decider from public.agent_actions where id = '60000000-0000-0000-0000-000000000001'), 'owner', 'the card only she could approve is an owner''s');
select results_eq($$ select parts->0->>'text', parts->1->>'status', parts->1 ? 'decider', parts->1 ? 'requestedBy' from public.messages where id = '40000000-0000-0000-0000-000000000002' $$,
  $$ values ('¿La creo?', 'pending', false, false) $$, '... and says so in the chat, the rest of the message as it was');
select is((select status from public.browser_handoffs where id = '80000000-0000-0000-0000-000000000001'), 'cancelled', 'the browser waiting for her is told she won''t come');
select is((select array_agg(connection_id order by connection_id) from public.connection_exits),
  array['90000000-0000-0000-0000-000000000001', '90000000-0000-0000-0000-000000000002']::uuid[],
  'the accounts she connected there are queued: not another''s, not an agent''s own access, not the other organisation''s');

-- She reads nothing of it, in any table.
create function pg_temp.sees(target uuid) returns text[] language plpgsql as $$
declare
  t text;
  n bigint;
  out text[] := '{}';
begin
  for t in select c.oid::regclass::text from pg_class c join pg_namespace s on s.oid = c.relnamespace join pg_attribute a on a.attrelid = c.oid and a.attname = 'org_id' and not a.attisdropped
           where s.nspname in ('public', 'health') and c.relkind = 'r' and has_table_privilege(c.oid, 'select') order by 1 loop
    execute format('select count(*) from %s where org_id = $1', t) into n using target;
    if n > 0 then out := out || t; end if;
  end loop;
  return out;
end;
$$;
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select is(pg_temp.sees('10000000-0000-0000-0000-000000000001'), '{}'::text[], 'she reads no row of it in any table');
select ok('threads' = any (pg_temp.sees('10000000-0000-0000-0000-000000000002')), '... and still reads the other organisation''s (so the walk does look)');

select throws_ok($$ select public.edit_message('40000000-0000-0000-0000-000000000001', 'otra cosa') $$, 'P0002', null, 'nor rewrites what she wrote there minutes ago');
reset role;
select throws_ok($$ select public.delete_message_of('40000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b') $$, 'P0002', null, '... nor deletes it');
-- What was under way when she left: a sign-in that ends, a card an answer was writing.
insert into public.connections (id, org_id, kind, provider, method, hint, connected_by, connected_by_name, for_agents) values
  ('90000000-0000-0000-0000-000000000006', '10000000-0000-0000-0000-000000000001', 'ai', 'claude', 'subscription', 'Max', '00000000-0000-0000-0000-00000000000b', 'Bea', true);
select is((select left_by from public.connection_exits where connection_id = '90000000-0000-0000-0000-000000000006'), '00000000-0000-0000-0000-00000000000b'::uuid, 'an account she finishes connecting after is queued too');
insert into public.agent_actions (id, org_id, thread_id, message_id, agent_id, tool, input, label, requested_by, decider) values
  ('60000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000002',
   '20000000-0000-0000-0000-000000000001', 'settings_create_routine', '{}', 'x', '00000000-0000-0000-0000-00000000000b', 'requester');
select is((select decider from public.agent_actions where id = '60000000-0000-0000-0000-000000000002'), 'owner', 'a card asked for by someone gone is an owner''s');
set local role authenticated;

-- 4. Invited again, with new levels.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select lives_ok($$ select public.invite_member('10000000-0000-0000-0000-000000000001', 'bea@example.com', 'member', '{"20000000-0000-0000-0000-000000000002": "none"}') $$, 'she can be invited again');
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select lives_ok($$ select public.accept_invitation((select id from public.my_invitations() limit 1)) $$, '... and comes back');
select is(public.agent_level('20000000-0000-0000-0000-000000000002'), 'none', 'the new invitation''s level counts, not the old one');
reset role;
select is((select count(*) from public.connection_exits_due(10)), 0::bigint, 'back before the engine got to them, her accounts stay');

-- 5. Roles, and an owner who leaves.
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select lives_ok($$ select public.set_member_role('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'owner') $$, 'an owner makes another');
reset role;
select is((select count(*) from public.agent_access where user_id = '00000000-0000-0000-0000-00000000000b' and org_id = '10000000-0000-0000-0000-000000000001'), 0::bigint, 'an owner keeps no levels');
insert into public.invitations (org_id, email, invited_by, invited_by_name) values
  ('10000000-0000-0000-0000-000000000001', 'ana@example.com', '00000000-0000-0000-0000-00000000000b', 'Bea');
set local role authenticated;
select lives_ok($$ select public.leave_organization('10000000-0000-0000-0000-000000000001') $$, 'then the first can leave');
reset role;
select is((select array_agg(distinct reports_to) from public.agents where org_id = '10000000-0000-0000-0000-000000000001'), array['00000000-0000-0000-0000-00000000000b'::uuid], 'her agents answer to the owner left');
select is((select count(*) from public.invitations where org_id = '10000000-0000-0000-0000-000000000001' and accepted_at is null), 0::bigint, 'no open invitation would let her back in');
-- An owner made a member: an agent hidden from members no longer answers to them.
update public.memberships set role = 'owner' where org_id = '10000000-0000-0000-0000-000000000001' and user_id = '00000000-0000-0000-0000-00000000000c';
update public.agents set member_default = 'none', reports_to = '00000000-0000-0000-0000-00000000000c' where id = '20000000-0000-0000-0000-000000000002';
update public.agents set reports_to = '00000000-0000-0000-0000-00000000000c' where id = '20000000-0000-0000-0000-000000000001';
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select lives_ok($$ select public.set_member_role('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000c', 'member') $$, 'an owner makes themselves a member while another is left');
reset role;
select is((select reports_to from public.agents where id = '20000000-0000-0000-0000-000000000002'), '00000000-0000-0000-0000-00000000000b'::uuid, 'an agent they no longer see passes to the owner');
select is((select reports_to from public.agents where id = '20000000-0000-0000-0000-000000000001'), '00000000-0000-0000-0000-00000000000c'::uuid, 'one they still see stays theirs');

-- 6. Connected again by someone else before the engine came: theirs, and forgotten.
update public.connections set connected_by = '00000000-0000-0000-0000-00000000000b' where id = '90000000-0000-0000-0000-000000000003';
select is((select count(*) from public.connection_exits_due(10) d where d.id = '90000000-0000-0000-0000-000000000003'), 0::bigint, 'an account connected again by someone else stays');

-- 7. A personal space is its person's, with others in it or not.
insert into public.organizations (id, slug, name, kind, created_by) values ('10000000-0000-0000-0000-000000000003', 'personal-ana', 'Personal', 'personal', '00000000-0000-0000-0000-00000000000a');
insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana'),
  ('10000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-00000000000c', 'owner', 'Cris');
insert into public.agents (id, org_id, name, ghost, department, is_main) values ('20000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000003', 'Dirección', 'base', 'direccion', true);
insert into public.agent_routines (org_id, agent_id, created_by, title, instruction, kind, hour, check_in)
select '10000000-0000-0000-0000-000000000003', '20000000-0000-0000-0000-000000000004', p, 'x', 'x', 'days', 9, 'dia'
from unnest(array['00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000c']::uuid[]) p;
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select throws_ok($$ select public.remove_member('10000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-00000000000a') $$, '55000', null, 'nobody takes a person out of their own space');
select throws_ok($$ select public.set_member_role('10000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-00000000000a', 'member') $$, '55000', null, '... nor makes them a member of it');
select lives_ok($$ select public.leave_organization('10000000-0000-0000-0000-000000000003') $$, 'someone else in it leaves, with the same daily question as its person');
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select throws_ok($$ select public.leave_organization('10000000-0000-0000-0000-000000000003') $$, '55000', null, 'its person doesn''t leave it');
reset role;
select is((select count(*) from public.agent_routines where org_id = '10000000-0000-0000-0000-000000000003' and check_in is not null), 1::bigint, 'only their own question is left');

select * from finish();
rollback;
