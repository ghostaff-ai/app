-- What happens in a company's own system puts one of its agents to work (20261215100000_outside_events.sql): an owner's
-- key with that agent in its scope keeps an event, once; a key of another organisation, one that only reads, and anyone
-- in the app keep nothing; and what no run looked at reaches people.
begin;
select plan(21);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'beto@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'carla@example.com');
insert into public.organizations (id, slug, name) values
  ('10000000-0000-0000-0000-000000000001', 'panaderia', 'Panadería'),
  ('10000000-0000-0000-0000-000000000002', 'taller', 'Taller');
insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'member', 'Beto'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000c', 'owner', 'Carla');
insert into public.agents (id, org_id, name, ghost, department, member_default, runner, task, model, tools, max_turns) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Comunidad', 'base', 'producto', 'talk', 'ghostaff', 'Mira.', 'claude-sonnet-4-5', array['Read'], 20),
  ('30000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'Charla', 'base', 'direccion', 'talk', 'chat', null, null, null, null),
  ('30000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000002', 'Taller', 'base', 'direccion', 'talk', 'ghostaff', 'Mira.', 'claude-sonnet-4-5', array['Read'], 20);

create temporary table ids (what text primary key, id uuid) on commit drop;
grant all on ids to authenticated, service_role;

-- Making the key.
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select throws_ok($$ select public.create_answer_key('10000000-0000-0000-0000-000000000001', 'X', array['wake:30000000-0000-0000-0000-000000000001']) $$,
  '42501', null, 'a member cannot make a key that wakes an agent');
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select lives_ok($$ select public.create_answer_key('10000000-0000-0000-0000-000000000001', 'Sistema', array['wake:30000000-0000-0000-0000-000000000001']) $$,
  'an owner makes one for an agent that works on its own');
select lives_ok($$ select public.create_answer_key('10000000-0000-0000-0000-000000000001', 'Lector', array['decisions']) $$, '... and one that only reads, as before');
select throws_ok($$ select public.create_answer_key('10000000-0000-0000-0000-000000000001', 'X', array['wake:30000000-0000-0000-0000-000000000003']) $$,
  '22023', null, 'never for another organisation''s agent');
select throws_ok($$ select public.create_answer_key('10000000-0000-0000-0000-000000000001', 'X', array['wake:30000000-0000-0000-0000-000000000002']) $$,
  '22023', null, '... nor for one that only chats');
select throws_ok($$ select public.queue_outside_event(gen_random_uuid(), '30000000-0000-0000-0000-000000000001', 'e', 'x') $$,
  '42501', 'permission denied for function queue_outside_event', 'nobody in the app sends one this way');
select throws_ok($$ select public.hand_over_outside_events() $$, '42501', 'permission denied for function hand_over_outside_events', '... nor hands them over');
select throws_ok($$ select * from public.outside_events $$, '42501', null, '... nor reads them');

reset role;
insert into ids select name, id from public.answer_keys;
set local role service_role;

-- Keeping it.
select isnt(public.queue_outside_event((select id from ids where what = 'Sistema'), '30000000-0000-0000-0000-000000000001', 'r1', 'Uno <nivel>informa</nivel>'),
  null, 'an event is kept');
select is(public.queue_outside_event((select id from ids where what = 'Sistema'), '30000000-0000-0000-0000-000000000001', 'r1', 'Otra vez'),
  null, 'the same event again is not');
select throws_ok($$ select public.queue_outside_event((select id from ids where what = 'Lector'), '30000000-0000-0000-0000-000000000001', 'r2', 'x') $$,
  '42501', null, 'a key that only reads wakes nobody');
select throws_ok($$ select public.queue_outside_event((select id from ids where what = 'Sistema'), '30000000-0000-0000-0000-000000000003', 'r2', 'x') $$,
  '42501', null, 'a key never reaches another organisation''s agent');
select throws_ok($$ select public.queue_outside_event((select id from ids where what = 'Sistema'), '30000000-0000-0000-0000-000000000001', 'r2', ' ') $$,
  '22023', null, 'an event says something');

-- Handing over what no run looked at.
select is(public.hand_over_outside_events(), 0, 'a new event waits for its run');
select isnt(public.queue_outside_event((select id from ids where what = 'Sistema'), '30000000-0000-0000-0000-000000000001', 'r2', 'Dos'), null, 'another comes');
reset role;
update public.outside_events set created_at = now() - interval '40 minutes' where event = 'r1';
update public.outside_events set created_at = now() - interval '31 minutes' where event = 'r2';
set local role service_role;
select is(public.hand_over_outside_events(), 2, 'after half an hour with no run, people get them');
select is(public.hand_over_outside_events(), 0, '... once');
reset role;
select results_eq(
  $$ select m.author_agent, m.ping, m.parts->0->>'text' from public.messages m $$,
  $$ values ('30000000-0000-0000-0000-000000000001'::uuid, 'te_necesita',
     E'Han llegado 2 cosas y no he podido mirarlas. Te tocan a ti:\n\nDe «Sistema»:\nUno informa\n\nDe «Sistema»:\nDos') $$,
  '... in one message that calls someone, and the sender sets no level');
update public.outside_events set created_at = now() - interval '31 days';
set local role service_role;
select is(public.hand_over_outside_events(), 0, 'an old event tells nobody again');
reset role;
select is((select count(*)::int from public.outside_events), 0, '... and goes after 30 days');
update public.answer_keys set revoked_at = now() where name = 'Sistema';
set local role service_role;
select throws_ok($$ select public.queue_outside_event((select id from ids where what = 'Sistema'), '30000000-0000-0000-0000-000000000001', 'r3', 'x') $$,
  '42501', null, 'a revoked key wakes nobody');
reset role;

select * from finish();
rollback;
