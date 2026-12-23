-- Agent drafts (20261209100000_agent_drafts.sql, agent-builder.md slice 2): an owner creates an agent
-- by talking to the main agent in a conversation only the organisation's owners see; the main agent
-- writes the draft as that owner; «Que empiece» makes the agent, its instructions, accounts and
-- routines in one go. A member, even one who talks to the main agent, and another organisation's
-- owner see and change nothing. The main agent's own chat stays its one chat.
begin;
select plan(42);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'bea@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'carla@example.com'),
  ('00000000-0000-0000-0000-00000000000d', 'dani@example.com');

insert into public.organizations (id, slug, name) values
  ('10000000-0000-0000-0000-000000000001', 'panaderia', 'Panadería'),
  ('10000000-0000-0000-0000-000000000002', 'taller', 'Taller');

insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000d', 'owner', 'Dani'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'member', 'Bea'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000c', 'owner', 'Carla');

-- Bea talks to Dirección, the main agent.
insert into public.agents (id, org_id, name, ghost, department, member_default, is_main) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Dirección', 'secretaria', 'direccion', 'talk', true),
  ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002', 'Dirección', 'secretaria', 'direccion', 'talk', true);

create temporary table ids (name text primary key, id uuid) on commit drop;
grant all on ids to authenticated, service_role;
-- Dirección's own chat exists before any draft.
insert into ids values ('chat', public.agent_chat('20000000-0000-0000-0000-000000000001'));

set local role authenticated;

-- Ana starts one.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
insert into ids select 'draft', id from public.create_agent_draft('10000000-0000-0000-0000-000000000001', 'Quiero alguien que lea las facturas que llegan a info@');
insert into ids select 'thread', thread_id from public.agent_drafts where id = (select id from ids where name = 'draft');

select results_eq(
  $$ select kind, agent_id, title from public.threads where id = (select id from ids where name = 'thread') $$,
  $$ values ('draft'::text, '20000000-0000-0000-0000-000000000001'::uuid, 'Nuevo agente'::text) $$,
  'the draft''s conversation is with the main agent, of kind draft');
select results_eq(
  $$ select author_user, parts->0->>'text' from public.messages where thread_id = (select id from ids where name = 'thread') $$,
  $$ values ('00000000-0000-0000-0000-00000000000a'::uuid, 'Quiero alguien que lea las facturas que llegan a info@'::text) $$,
  '... and Ana''s words are its first message');
select results_eq(
  $$ select status, name, ghost, task, routines from public.agent_drafts where id = (select id from ids where name = 'draft') $$,
  $$ values ('open'::text, null::text, 'base'::text, null::text, '[]'::jsonb) $$,
  'the draft starts empty and open');
select isnt(
  (select id from ids where name = 'thread'), (select id from ids where name = 'chat'),
  'it is not Dirección''s own chat');
select is(
  (select count(*) from public.my_threads('10000000-0000-0000-0000-000000000001') where kind = 'draft'), 0::bigint,
  'it is not listed among the chats');
select throws_ok(
  $$ select public.create_agent_draft('10000000-0000-0000-0000-000000000001', '   ') $$,
  '22023', null, 'a draft needs words to start from');

-- The main agent writes it, as Ana.
select lives_ok($$ select public.update_agent_draft((select id from ids where name = 'draft'), '{
  "name": "Facturas", "ghost": "finanzas", "department": "finanzas",
  "description": "Lee las facturas de info@ y las deja en Drive",
  "task": "Cada mañana lees las facturas nuevas de info@.",
  "accounts": ["google", "google"],
  "routines": [{"title": "Facturas del día", "instruction": "Mira las facturas nuevas", "kind": "days", "weekdays": [1, 3, 5, 3], "hour": 9}]
}'::jsonb) $$, 'the draft is written with every field');
select results_eq(
  $$ select name, ghost, department, accounts, routines from public.agent_drafts where id = (select id from ids where name = 'draft') $$,
  $$ values ('Facturas'::text, 'finanzas'::text, 'finanzas'::text, array['google']::text[],
             '[{"title": "Facturas del día", "instruction": "Mira las facturas nuevas", "kind": "days", "weekdays": [1, 3, 5], "month_day": null, "hour": 9, "minute": 0}]'::jsonb) $$,
  '... stored clean: accounts once, weekdays once, the minute at 0');
select lives_ok($$ select public.update_agent_draft((select id from ids where name = 'draft'), '{"description": null}'::jsonb) $$, 'a field set to null is cleared');
select is((select description from public.agent_drafts where id = (select id from ids where name = 'draft')), null, '... and only that field');
select is((select name from public.agent_drafts where id = (select id from ids where name = 'draft')), 'Facturas', '... the rest stays');

select throws_ok($$ select public.update_agent_draft((select id from ids where name = 'draft'), '{"runner": "ghostaff"}'::jsonb) $$,
  '22023', null, 'only the draft''s own fields');
select throws_ok($$ select public.update_agent_draft((select id from ids where name = 'draft'), '{"ghost": "dragon"}'::jsonb) $$,
  '23514', null, 'a ghost that exists');
select throws_ok($$ select public.update_agent_draft((select id from ids where name = 'draft'), '{"department": "cocina"}'::jsonb) $$,
  '23514', null, 'a department that exists');
select throws_ok($$ select public.update_agent_draft((select id from ids where name = 'draft'), jsonb_build_object('description', repeat('x', 301))) $$,
  '22023', null, 'a description of up to 300 characters');
select throws_ok($$ select public.update_agent_draft((select id from ids where name = 'draft'), '{"routines": [{"title": "Cada 5 días", "instruction": "x", "kind": "days", "weekdays": [8], "hour": 9}]}'::jsonb) $$,
  '22023', null, 'a weekday is 1 to 7');
select throws_ok($$ select public.update_agent_draft((select id from ids where name = 'draft'), '{"routines": [{"title": "Mes", "instruction": "x", "kind": "monthly", "month_day": 31, "hour": 9}]}'::jsonb) $$,
  '22023', null, 'a day of the month is 1 to 28');
select throws_ok($$ select public.update_agent_draft((select id from ids where name = 'draft'), '{"routines": [{"title": "Sin hora", "instruction": "x", "kind": "days", "weekdays": [1]}]}'::jsonb) $$,
  '22023', null, 'a routine has an hour');
select throws_ok($$ select public.update_agent_draft((select id from ids where name = 'draft'), '{"routines": [{"instruction": "x", "kind": "days", "weekdays": [1], "hour": 9}]}'::jsonb) $$,
  '22023', null, 'a routine has a title');
select throws_ok($$ select public.update_agent_draft((select id from ids where name = 'draft'), '{"accounts": "google"}'::jsonb) $$,
  '22023', null, 'accounts are a list');

-- Dani, the other owner, reads and continues it.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000d", "role": "authenticated"}';
select is((select count(*) from public.agent_drafts where id = (select id from ids where name = 'draft')), 1::bigint, 'another owner reads the draft');
select is((select count(*) from public.messages where thread_id = (select id from ids where name = 'thread')), 1::bigint, '... and its conversation');
select lives_ok($$ select public.post_message((select id from ids where name = 'thread'), 'Y que me avise si falta alguna') $$, '... and writes in it');

-- Bea talks to Dirección, but the draft is the owners'.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select is(public.thread_level((select id from ids where name = 'chat')), 'talk', 'Bea talks in Dirección''s chat');
select is(public.thread_level((select id from ids where name = 'thread')), 'none', '... but has no level on the draft''s conversation');
select is((select count(*) from public.agent_drafts), 0::bigint, '... sees no draft');
select is((select count(*) from public.threads where id = (select id from ids where name = 'thread')), 0::bigint, '... nor its thread');
select is((select count(*) from public.messages where thread_id = (select id from ids where name = 'thread')), 0::bigint, '... nor its messages');
select throws_ok($$ select public.post_message((select id from ids where name = 'thread'), 'hola') $$, '42501', null, '... nor writes in it');
select throws_ok($$ select public.update_agent_draft((select id from ids where name = 'draft'), '{"name": "Mío"}'::jsonb) $$, 'P0002', null, '... nor changes the draft');
select throws_ok($$ select public.start_agent_draft((select id from ids where name = 'draft')) $$, 'P0002', null, '... nor starts it');
select throws_ok($$ select public.create_agent_draft('10000000-0000-0000-0000-000000000001', 'Uno para mí') $$, '42501', null, '... nor starts a draft');

-- Carla, owner of another organisation, sees and changes nothing.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select is((select count(*) from public.agent_drafts where id = (select id from ids where name = 'draft')), 0::bigint, 'another organisation''s owner sees no draft');
select throws_ok($$ select public.abandon_agent_draft((select id from ids where name = 'draft')) $$, 'P0002', null, '... nor discards it');

-- «Que empiece».
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
insert into ids select 'agent', id from public.start_agent_draft((select id from ids where name = 'draft'));
select results_eq(
  $$ select name, ghost, department, task, accounts, is_main, slug from public.agents where id = (select id from ids where name = 'agent') $$,
  $$ values ('Facturas'::text, 'finanzas'::text, 'finanzas'::text, 'Cada mañana lees las facturas nuevas de info@.'::text, array['google']::text[], false, 'facturas'::text) $$,
  'starting makes the agent, with its instructions, accounts and a slug from its name');
select results_eq(
  $$ select title, kind, weekdays, hour, minute from public.agent_routines where agent_id = (select id from ids where name = 'agent') $$,
  $$ values ('Facturas del día'::text, 'days'::text, array[1, 3, 5]::smallint[], 9::smallint, 0::smallint) $$,
  '... and its routines');
select results_eq(
  $$ select status, agent_id from public.agent_drafts where id = (select id from ids where name = 'draft') $$,
  $$ select 'started'::text, id from ids where name = 'agent' $$,
  '... and the draft points at it');
select results_eq(
  $$ select task_unwritten, task_in_record from public.agents where id = (select id from ids where name = 'agent') $$,
  $$ values (true, false) $$,
  '... and its instructions are owed to the record until the sync reads them back');
select throws_ok($$ select public.start_agent_draft((select id from ids where name = 'draft')) $$, '22023', null, 'a draft starts once');

-- A draft without instructions does not start; discarding one keeps its conversation.
insert into ids select 'empty', id from public.create_agent_draft('10000000-0000-0000-0000-000000000001', 'Otro más');
select throws_ok($$ select public.start_agent_draft((select id from ids where name = 'empty')) $$, '22023', null, 'a draft needs a name and instructions to start');
select lives_ok($$ select public.abandon_agent_draft((select id from ids where name = 'empty')) $$, 'an owner discards a draft');

-- Dirección's chat is still its one chat: what it posts goes there, not to a draft.
reset role;
select is(public.agent_chat('20000000-0000-0000-0000-000000000001'), (select id from ids where name = 'chat'), 'the main agent''s chat stays its own, drafts besides');

select * from finish();
rollback;
