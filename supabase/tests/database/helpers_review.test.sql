-- What the review of agents under agents found (20261218100000_helpers_review.sql): a helper's ask always reaches
-- someone who can answer in it; the main agent stays under a person; the tick's functions are the engine's only; no
-- loop, a boss of the same organisation, and since and the person following a boss, whoever writes; a boss's «te
-- necesita» in its helper's chat reaches the person at the top; only real boss turns count; an ask that answered a
-- person wakes no boss; and deleting a boss with its helpers, or a whole organisation, works.
begin;
select plan(36);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'bea@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'ola@example.com'),
  ('00000000-0000-0000-0000-00000000000d', 'dani@example.com');

insert into public.organizations (id, slug, name) values
  ('10000000-0000-0000-0000-000000000001', 'panaderia', 'Panadería'),
  ('10000000-0000-0000-0000-000000000002', 'taller', 'Taller'),
  ('10000000-0000-0000-0000-000000000003', 'vivero', 'Vivero');

insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'member', 'Bea'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000d', 'member', 'Dani'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000c', 'owner', 'Ola'),
  ('10000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-00000000000c', 'owner', 'Ola');

-- The bakery: Dirección (main, Bea's); Correo, Archivo and Nóminas talk to members; Secreto only reads for them.
insert into public.agents (id, org_id, name, ghost, department, member_default, is_main, reports_to) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Dirección', 'base', 'direccion', 'talk', true, '00000000-0000-0000-0000-00000000000b'),
  ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'Correo', 'base', 'direccion', 'talk', false, '00000000-0000-0000-0000-00000000000a'),
  ('20000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', 'Archivo', 'base', 'direccion', 'talk', false, '00000000-0000-0000-0000-00000000000a'),
  ('20000000-0000-0000-0000-000000000006', '10000000-0000-0000-0000-000000000001', 'Nóminas', 'base', 'finanzas', 'talk', false, '00000000-0000-0000-0000-00000000000a'),
  ('20000000-0000-0000-0000-000000000005', '10000000-0000-0000-0000-000000000001', 'Secreto', 'base', 'direccion', 'read', false, '00000000-0000-0000-0000-00000000000a'),
  ('20000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000002', 'Taller', 'base', 'direccion', 'talk', false, '00000000-0000-0000-0000-00000000000c'),
  ('20000000-0000-0000-0000-000000000007', '10000000-0000-0000-0000-000000000003', 'Vivero', 'base', 'direccion', 'talk', false, '00000000-0000-0000-0000-00000000000c');

insert into public.device_tokens (user_id, token, platform, bundle_id, time_zone) values
  ('00000000-0000-0000-0000-00000000000a', 'tok-ana', 'android', 'ai.ghostaff.app.dev', 'Europe/Madrid'),
  ('00000000-0000-0000-0000-00000000000b', 'tok-bea', 'android', 'ai.ghostaff.app.dev', 'Europe/Madrid');

-- A helper's ask must reach someone who can answer in it ------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select throws_ok($$ select public.set_agent_reports_to_agent('20000000-0000-0000-0000-000000000005', '20000000-0000-0000-0000-000000000001') $$,
  '22023', 'the person at the top cannot talk in this agent: let them first', 'never under a boss whose person only reads it');
select lives_ok($$ select public.set_agent_reports_to_agent('20000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000001') $$,
  'Correo goes under Dirección: Bea talks in it');
select throws_ok($$ select public.set_agent_access('20000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000b', 'read') $$,
  '22023', 'this agent''s asks reach that person: they must be able to answer in it', 'the person at a helper''s top keeps talking in it');
select lives_ok($$ select public.set_agent_access('20000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000d', 'read') $$,
  'Dani may be lowered in Correo: he is nobody''s top');
select throws_ok($$ select public.set_agent_reports_to('20000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000d') $$,
  '22023', 'that person cannot talk in an agent under this one: let them first', '... so Dirección cannot go to him with Correo under it');

-- The main agent stays under a person.
select throws_ok($$ select public.set_agent_reports_to_agent('20000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000003') $$,
  '22023', 'the main agent answers to a person', 'never the main agent under another');

-- The tick's functions are the engine's only.
select throws_ok($$ select * from public.boss_wakes_due(10) $$, '42501', null, 'a member cannot list helpers'' asks');
select throws_ok($$ select public.agent_person('20000000-0000-0000-0000-000000000002') $$, '42501', null, '... nor read who is at a top');
select throws_ok($$ select public.hand_helper_ask('20000000-0000-0000-0000-000000000002', false) $$, '42501', null, '... nor hand an ask');
reset role;

-- Whoever writes ----------------------------------------------------------------------------------------------------
select lives_ok($$ update public.agents set reports_to_agent = '20000000-0000-0000-0000-000000000002' where id = '20000000-0000-0000-0000-000000000003' $$,
  'a boss written directly, as a service-role PATCH does');
select is((select reports_to from public.agents where id = '20000000-0000-0000-0000-000000000003'), null,
  '... takes the agent''s person away');
select isnt((select reports_to_agent_since from public.agents where id = '20000000-0000-0000-0000-000000000003'), null,
  '... and starts its since');
select throws_ok($$ update public.agents set reports_to_agent = '20000000-0000-0000-0000-000000000003' where id = '20000000-0000-0000-0000-000000000002' $$,
  '22023', 'that agent answers to this one: it would be a loop', 'no loop written directly either');
select throws_ok($$ update public.agents set reports_to_agent = '20000000-0000-0000-0000-000000000003' where id = '20000000-0000-0000-0000-000000000001' $$,
  '22023', 'the main agent answers to a person', '... nor the main agent under another');
set constraints agents_reports_to_agent_same_org immediate;
select throws_ok($$ update public.agents set reports_to_agent = '20000000-0000-0000-0000-000000000004' where id = '20000000-0000-0000-0000-000000000006' $$,
  '23503', null, 'never a boss of another organisation, at the table');
set constraints agents_reports_to_agent_same_org deferred;
select lives_ok($$ update public.agents set reports_to = '00000000-0000-0000-0000-00000000000a' where id = '20000000-0000-0000-0000-000000000006' $$,
  'a person written directly');
update public.agents set reports_to_agent = '20000000-0000-0000-0000-000000000001' where id = '20000000-0000-0000-0000-000000000006';
update public.agents set reports_to = '00000000-0000-0000-0000-00000000000a' where id = '20000000-0000-0000-0000-000000000006';
select is((select reports_to_agent from public.agents where id = '20000000-0000-0000-0000-000000000006'), null,
  '... takes the agent from its boss');
select is((select reports_to_agent_since from public.agents where id = '20000000-0000-0000-0000-000000000006'), null,
  '... and ends its since');

-- Who is told -------------------------------------------------------------------------------------------------------
insert into public.threads (id, org_id, agent_id, title) values
  ('30000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', 'Correo');

-- Dirección hands Correo's ask to a person without writing her @name: Bea, at the top, hears it.
insert into public.messages (id, thread_id, org_id, author_kind, author_agent, author_name, parts, state, ping) values
  ('40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001',
   'agent', '20000000-0000-0000-0000-000000000001', 'Dirección', '[{"type": "text", "text": "Hace falta una persona para la carta de Hacienda."}]', 'done', 'te_necesita');
select is((select array_agg(user_id) from public.push_outbox where message_id = '40000000-0000-0000-0000-000000000001'),
  array['00000000-0000-0000-0000-00000000000b'::uuid], 'a boss''s «te necesita» in its helper''s chat reaches the person at the top');
-- Archivo is not Correo's boss: the same words from it tell nobody.
insert into public.messages (id, thread_id, org_id, author_kind, author_agent, author_name, parts, state, ping) values
  ('40000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001',
   'agent', '20000000-0000-0000-0000-000000000003', 'Archivo', '[{"type": "text", "text": "Hace falta una persona."}]', 'done', 'te_necesita');
select is((select count(*)::integer from public.push_outbox where message_id = '40000000-0000-0000-0000-000000000002'), 0,
  '... another agent''s does not');

-- The tick ----------------------------------------------------------------------------------------------------------
-- Correo asks a person; and answers Bea's own question with another ask, which already reached her.
insert into public.messages (id, thread_id, org_id, author_kind, author_agent, author_name, parts, state, ping) values
  ('40000000-0000-0000-0000-000000000003', '30000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001',
   'agent', '20000000-0000-0000-0000-000000000002', 'Correo', '[{"type": "text", "text": "¿Contesto a Hacienda?"}]', 'done', 'te_necesita');
insert into public.messages (id, thread_id, org_id, author_kind, author_user, author_name, parts, state) values
  ('40000000-0000-0000-0000-000000000004', '30000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001',
   'person', '00000000-0000-0000-0000-00000000000b', 'Bea', '[{"type": "text", "text": "¿Qué ha llegado?"}]', 'done');
insert into public.messages (id, thread_id, org_id, author_kind, author_agent, author_name, parts, state, ping, reply_to) values
  ('40000000-0000-0000-0000-000000000005', '30000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001',
   'agent', '20000000-0000-0000-0000-000000000002', 'Correo', '[{"type": "text", "text": "Una carta. ¿La abro?"}]', 'done', 'te_necesita',
   '40000000-0000-0000-0000-000000000004');
select is((select array_agg(message_id) from public.boss_wakes_due(50) where thread_id = '30000000-0000-0000-0000-000000000002'),
  array['40000000-0000-0000-0000-000000000003'::uuid], 'only the ask that answered nobody wakes the boss');
select is((select recent_wakes from public.boss_wakes_due(50) where message_id = '40000000-0000-0000-0000-000000000003'), 0,
  'no boss turn yet today');

-- Asks handed straight to someone are not boss turns.
update public.messages set boss_woken_at = now(), boss_wake = 'person' where id = '40000000-0000-0000-0000-000000000002';
select is((select recent_wakes from public.boss_wakes_due(50) where message_id = '40000000-0000-0000-0000-000000000003'), 0,
  'an ask handed to the person is not counted as a wake');
update public.messages set boss_wake = 'boss' where id = '40000000-0000-0000-0000-000000000002';
select is((select recent_wakes from public.boss_wakes_due(50) where message_id = '40000000-0000-0000-0000-000000000003'), 1,
  '... a boss turn is');

delete from public.push_outbox;
select is(public.hand_helper_ask('40000000-0000-0000-0000-000000000003', false), 1, 'an ask handed to the person at the top');
select is((select array_agg(user_id) from public.push_outbox where message_id = '40000000-0000-0000-0000-000000000003'),
  array['00000000-0000-0000-0000-00000000000b'::uuid], '... reaches her');
select is((select boss_wake from public.messages where id = '40000000-0000-0000-0000-000000000003'), 'person', '... and is claimed as hers');
select is(public.hand_helper_ask('40000000-0000-0000-0000-000000000003', true), null, '... once: a second hand-over finds it claimed');
select is(public.hand_helper_ask('40000000-0000-0000-0000-000000000005', true), 1, 'an ask handed to the owners');
select is((select array_agg(user_id) from public.push_outbox where message_id = '40000000-0000-0000-0000-000000000005'),
  array['00000000-0000-0000-0000-00000000000a'::uuid], '... reaches Ana, the owner');

-- Deleting ----------------------------------------------------------------------------------------------------------
-- Correo and Dirección go in one statement: Archivo, under Correo, answers to Dirección's person.
delete from public.threads where id = '30000000-0000-0000-0000-000000000002';
select lives_ok($$ delete from public.agents where id in ('20000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000001') $$,
  'a boss and its boss deleted in one statement');
select is((select reports_to from public.agents where id = '20000000-0000-0000-0000-000000000003'),
  '00000000-0000-0000-0000-00000000000b'::uuid, '... leave the helper to the first line above that stays');
select lives_ok($$ set constraints agents_reports_to_agent_same_org immediate $$, '... and nothing points at an agent gone');
set constraints agents_reports_to_agent_same_org deferred;

-- A boss and its helper in an organisation deleted whole, and in one deleted agent by agent at once.
insert into public.agents (id, org_id, name, ghost, department, member_default, reports_to_agent) values
  ('20000000-0000-0000-0000-000000000008', '10000000-0000-0000-0000-000000000002', 'Ayudante', 'base', 'direccion', 'talk', '20000000-0000-0000-0000-000000000004'),
  ('20000000-0000-0000-0000-000000000009', '10000000-0000-0000-0000-000000000003', 'Semillas', 'base', 'direccion', 'talk', '20000000-0000-0000-0000-000000000007');
select lives_ok($$ delete from public.organizations where id = '10000000-0000-0000-0000-000000000002' $$,
  'an organisation with a boss and its helper is deleted');
select lives_ok($$ delete from public.agents where org_id = '10000000-0000-0000-0000-000000000003' $$,
  'every agent of an organisation, boss and helper, deleted at once');
select lives_ok($$ set constraints agents_reports_to_agent_same_org immediate $$, '... with nothing left pointing at them');

select * from finish();
rollback;
