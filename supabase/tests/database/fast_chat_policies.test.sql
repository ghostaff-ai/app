-- The chat policies read through readable_threads() (20261218300000_fast_chat_policies.sql): asked once per query,
-- not per row, with the same rule. Who reads what is covered by team_chat, chat_actions and conversation_visibility;
-- this covers the set itself, that it answers as thread_level_for() does now that it writes the rule out
-- (20261225100000_fast_reads.sql), and that the policies keep using it.
begin;
select plan(13);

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

-- The set against the rule for one chat, for every person and every chat: each default of an agent under each level a
-- person may have on it, a draft, General, and two people of both organisations.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000d', 'dani@example.com'),
  ('00000000-0000-0000-0000-00000000000e', 'eva@example.com');
insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000d', 'member', 'Dani'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000d', 'owner', 'Dani'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000b', 'member', 'Bea');
insert into public.agents (id, org_id, name, ghost, department, member_default)
select ('2000000' || o || '-0000-0000-0000-0000000000' || d.n || l.n)::uuid, ('10000000-0000-0000-0000-00000000000' || o)::uuid,
       'Agente ' || d.level || ' ' || l.n, 'base', 'finanzas', d.level
from generate_series(1, 2) o, (values (1, 'none'), (2, 'read'), (3, 'talk')) d (n, level), generate_series(0, 3) l (n);
-- Its last digit: 0, no level of her own; 1 to 3, one that says otherwise or the same.
insert into public.agent_access (org_id, agent_id, user_id, level)
select a.org_id, a.id, '00000000-0000-0000-0000-00000000000b', (array['none', 'read', 'talk'])[right(a.id::text, 1)::int]
from public.agents a where a.name like 'Agente %' and right(a.id::text, 1) <> '0';
insert into public.threads (org_id, kind, agent_id, title)
select a.org_id, 'agent', a.id, a.name from public.agents a where a.name like 'Agente %';
insert into public.threads (org_id, kind, agent_id, title)
select a.org_id, 'draft', a.id, 'Un borrador' from public.agents a where a.name = 'Agente talk 0';

create temporary table by_the_set (person uuid, thread uuid) on commit drop;
create temporary table by_the_rule (person uuid, thread uuid) on commit drop;
grant all on by_the_set, by_the_rule to authenticated;
do $$
declare
  p uuid;
begin
  for p in select id from auth.users loop
    insert into by_the_rule
    select p, t.id from public.threads t
    join public.memberships m on m.org_id = t.org_id and m.user_id = p
    where public.thread_level_for(t.id, p) <> 'none';
    perform set_config('request.jwt.claims', jsonb_build_object('sub', p, 'role', 'authenticated')::text, true);
    set local role authenticated;
    insert into by_the_set select p, id from public.readable_threads();
    reset role;
  end loop;
end;
$$;
select is_empty($$ (table by_the_set except all table by_the_rule) union all (table by_the_rule except all table by_the_set) $$,
  'every person gets the chats the rule for one chat lets them read, and no other');
select results_eq(
  $$ select p.display_name, t.kind, count(s.thread)::int, count(*)::int
     from public.threads t join public.memberships p on p.org_id = t.org_id
     left join by_the_set s on s.thread = t.id and s.person = p.user_id
     where t.org_id = '10000000-0000-0000-0000-000000000001' group by 1, 2 order by 1, 2 $$,
  $$ values ('Ana', 'agent', 13, 13), ('Ana', 'draft', 1, 1), ('Ana', 'general', 1, 1),
            ('Bea', 'agent', 8, 13), ('Bea', 'draft', 0, 1), ('Bea', 'general', 1, 1),
            ('Dani', 'agent', 8, 13), ('Dani', 'draft', 0, 1), ('Dani', 'general', 1, 1) $$,
  'a member reads those not at «Nada» for them and General, never a draft; an owner all');
select is((select count(*)::int from by_the_set where person = '00000000-0000-0000-0000-00000000000e'), 0,
  'who belongs to no organisation reads none');
select ok(
  (select prosrc !~ '(thread|agent)_level' from pg_proc where oid = 'public.readable_threads()'::regprocedure),
  'the set asks no function per chat');
select ok(
  (select not proargnames @> '{following}' from pg_proc where oid = 'public.my_threads(uuid, uuid)'::regprocedure),
  'the chat list does not say who follows a chat, which read all its messages');
select ok(
  exists (select 1 from pg_index where indrelid = 'public.messages'::regclass and pg_get_indexdef(indexrelid) like '%(reply_to) WHERE (reply_to IS NOT NULL)')
  and exists (select 1 from pg_index where indrelid = 'public.push_outbox'::regclass and pg_get_indexdef(indexrelid) like '%(message_id) WHERE (message_id IS NOT NULL)'),
  'deleting a message finds its answers and its pushes by an index');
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
