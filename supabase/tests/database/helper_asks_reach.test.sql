-- A helper's ask reaches someone who can answer it, whoever writes who answers to whom (20261218100000_helpers_review.sql):
-- the person at the top must talk in a helper and in every helper below it, on a direct write too; a job agent is
-- never a boss; an ask still waiting when its helper moves, whose boss turn failed, or whose top cannot answer in
-- it goes to the person at the top or to the owners.
begin;
select plan(19);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'bea@example.com');

insert into public.organizations (id, slug, name) values
  ('10000000-0000-0000-0000-000000000001', 'panaderia', 'Panadería');

insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'member', 'Bea');

-- Dirección (main, Bea's); Correo and Archivo talk to members; Secreto only reads for them; Releaser is a job.
insert into public.agents (id, org_id, name, ghost, department, member_default, is_main, reports_to) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Dirección', 'base', 'direccion', 'talk', true, '00000000-0000-0000-0000-00000000000b'),
  ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'Correo', 'base', 'direccion', 'talk', false, '00000000-0000-0000-0000-00000000000a'),
  ('20000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', 'Archivo', 'base', 'direccion', 'talk', false, '00000000-0000-0000-0000-00000000000a'),
  ('20000000-0000-0000-0000-000000000005', '10000000-0000-0000-0000-000000000001', 'Secreto', 'base', 'direccion', 'read', false, '00000000-0000-0000-0000-00000000000a');
insert into public.agents (id, org_id, name, ghost, department, member_default, reports_to, runner, job_project, job_region, job_name, job_identity) values
  ('20000000-0000-0000-0000-000000000006', '10000000-0000-0000-0000-000000000001', 'Releaser', 'base', 'producto', 'talk', '00000000-0000-0000-0000-00000000000a',
   'ordago_job', 'ordago-agents', 'europe-west1', 'ordago-releaser', 'ordago-releaser@ordago-agents.iam.gserviceaccount.com');

insert into public.device_tokens (user_id, token, platform, bundle_id, time_zone) values
  ('00000000-0000-0000-0000-00000000000a', 'tok-ana', 'android', 'ai.ghostaff.app.dev', 'Europe/Madrid'),
  ('00000000-0000-0000-0000-00000000000b', 'tok-bea', 'android', 'ai.ghostaff.app.dev', 'Europe/Madrid');

insert into public.threads (id, org_id, agent_id, title) values
  ('30000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000003', 'Archivo');

-- Whoever writes ----------------------------------------------------------------------------------------------------
select throws_ok($$ update public.agents set reports_to_agent = '20000000-0000-0000-0000-000000000006' where id = '20000000-0000-0000-0000-000000000002' $$,
  '22023', 'a job agent cannot look after another agent', 'never under a job agent, written directly');
select throws_ok($$ update public.agents set reports_to_agent = '20000000-0000-0000-0000-000000000001' where id = '20000000-0000-0000-0000-000000000005' $$,
  '22023', 'the person at the top cannot talk in this agent: let them first', 'never under a boss whose person only reads it, written directly');
select throws_ok($$ insert into public.agents (org_id, name, ghost, department, member_default, reports_to_agent)
  values ('10000000-0000-0000-0000-000000000001', 'Nuevo', 'base', 'direccion', 'read', '20000000-0000-0000-0000-000000000001') $$,
  '22023', 'the person at the top cannot talk in this agent: let them first', '... nor made there');

-- Archivo under Correo (Ana at the top), and Bea only reads Archivo.
update public.agents set reports_to_agent = '20000000-0000-0000-0000-000000000002' where id = '20000000-0000-0000-0000-000000000003';
insert into public.agent_access (agent_id, user_id, org_id, level, set_by) values
  ('20000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-00000000000b', '10000000-0000-0000-0000-000000000001', 'read', '00000000-0000-0000-0000-00000000000a');

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select throws_ok($$ select public.set_agent_reports_to_agent('20000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000001') $$,
  '22023', 'the person at the top cannot talk in this agent: let them first', 'never under a boss whose person cannot talk in a helper below');
reset role;
select throws_ok($$ update public.agents set reports_to = '00000000-0000-0000-0000-00000000000b' where id = '20000000-0000-0000-0000-000000000002' $$,
  '22023', 'that person cannot talk in an agent under this one: let them first', '... nor a person, written directly');

-- Asks that would wait forever ----------------------------------------------------------------------------------------
-- Archivo asks; then goes back to answering to Ana: the ask its boss never took is hers now.
insert into public.messages (id, thread_id, org_id, author_kind, author_agent, author_name, parts, state, ping) values
  ('40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001',
   'agent', '20000000-0000-0000-0000-000000000003', 'Archivo', '[{"type": "text", "text": "¿Archivo la factura?"}]', 'done', 'te_necesita');
select is((select count(*)::integer from public.push_outbox where message_id = '40000000-0000-0000-0000-000000000001'), 0,
  'a helper''s ask tells nobody at once');
update public.agents set reports_to = '00000000-0000-0000-0000-00000000000a' where id = '20000000-0000-0000-0000-000000000003';
select is((select boss_wake from public.messages where id = '40000000-0000-0000-0000-000000000001'), 'person',
  'a helper that leaves its boss hands over what its boss never took');
select is((select array_agg(user_id) from public.push_outbox where message_id = '40000000-0000-0000-0000-000000000001'),
  array['00000000-0000-0000-0000-00000000000a'::uuid], '... to the person at the top now');

-- Under Correo again; an ask whose boss turn fails goes to Ana.
update public.agents set reports_to_agent = '20000000-0000-0000-0000-000000000002' where id = '20000000-0000-0000-0000-000000000003';
insert into public.messages (id, thread_id, org_id, author_kind, author_agent, author_name, parts, state, ping, boss_woken_at, boss_wake) values
  ('40000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001',
   'agent', '20000000-0000-0000-0000-000000000003', 'Archivo', '[{"type": "text", "text": "¿Y esta?"}]', 'done', 'te_necesita', now(), 'boss');
insert into public.messages (id, thread_id, org_id, author_kind, author_agent, author_name, parts, state, reply_to) values
  ('40000000-0000-0000-0000-000000000003', '30000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001',
   'agent', '20000000-0000-0000-0000-000000000002', 'Correo', '[]', 'working', '40000000-0000-0000-0000-000000000002');
update public.messages set state = 'failed', parts = '[{"type": "text", "text": "No he podido acabar."}]' where id = '40000000-0000-0000-0000-000000000003';
select is((select boss_wake from public.messages where id = '40000000-0000-0000-0000-000000000002'), 'person',
  'an ask whose boss turn failed goes to the person at the top');
select is((select array_agg(user_id) from public.push_outbox where message_id = '40000000-0000-0000-0000-000000000002'),
  array['00000000-0000-0000-0000-00000000000a'::uuid], '... who is told');
-- Archivo's own failure is not a boss's turn.
insert into public.messages (id, thread_id, org_id, author_kind, author_agent, author_name, parts, state, ping, boss_woken_at, boss_wake) values
  ('40000000-0000-0000-0000-000000000004', '30000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001',
   'agent', '20000000-0000-0000-0000-000000000003', 'Archivo', '[{"type": "text", "text": "¿Y la otra?"}]', 'done', 'te_necesita', now(), 'boss');
insert into public.messages (id, thread_id, org_id, author_kind, author_agent, author_name, parts, state, reply_to) values
  ('40000000-0000-0000-0000-000000000005', '30000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001',
   'agent', '20000000-0000-0000-0000-000000000003', 'Archivo', '[]', 'working', '40000000-0000-0000-0000-000000000004');
update public.messages set state = 'failed' where id = '40000000-0000-0000-0000-000000000005';
select is((select boss_wake from public.messages where id = '40000000-0000-0000-0000-000000000004'), 'boss',
  '... the helper''s own failure hands nothing over');

-- A top who cannot answer in the helper: the owners, even when the person was asked for.
delete from public.agent_access where agent_id = '20000000-0000-0000-0000-000000000003';
update public.agents set reports_to_agent = '20000000-0000-0000-0000-000000000001' where id = '20000000-0000-0000-0000-000000000003';
select is(public.agent_person('20000000-0000-0000-0000-000000000003'), '00000000-0000-0000-0000-00000000000b'::uuid, 'Archivo under Dirección: Bea at the top');
insert into public.agent_access (agent_id, user_id, org_id, level, set_by) values
  ('20000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-00000000000b', '10000000-0000-0000-0000-000000000001', 'read', '00000000-0000-0000-0000-00000000000a');
insert into public.messages (id, thread_id, org_id, author_kind, author_agent, author_name, parts, state, ping) values
  ('40000000-0000-0000-0000-000000000006', '30000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001',
   'agent', '20000000-0000-0000-0000-000000000003', 'Archivo', '[{"type": "text", "text": "¿Pago esto?"}]', 'done', 'te_necesita');
select is(public.hand_helper_ask('40000000-0000-0000-0000-000000000006', false), 1, 'handed to a top who only reads the helper');
select is((select boss_wake from public.messages where id = '40000000-0000-0000-0000-000000000006'), 'owners', '... it goes to the owners');
select is((select array_agg(user_id) from public.push_outbox where message_id = '40000000-0000-0000-0000-000000000006'),
  array['00000000-0000-0000-0000-00000000000a'::uuid], '... Ana');
delete from public.agent_access where agent_id = '20000000-0000-0000-0000-000000000003';

-- A boss deleted with an ask waiting: its helper is passed on, and the ask with it.
update public.agents set reports_to_agent = '20000000-0000-0000-0000-000000000002' where id = '20000000-0000-0000-0000-000000000003';
insert into public.messages (id, thread_id, org_id, author_kind, author_agent, author_name, parts, state, ping) values
  ('40000000-0000-0000-0000-000000000007', '30000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001',
   'agent', '20000000-0000-0000-0000-000000000003', 'Archivo', '[{"type": "text", "text": "¿Guardo el contrato?"}]', 'done', 'te_necesita');
select lives_ok($$ delete from public.agents where id = '20000000-0000-0000-0000-000000000002' $$, 'a boss with an ask waiting is deleted');
select is((select reports_to from public.agents where id = '20000000-0000-0000-0000-000000000003'),
  '00000000-0000-0000-0000-00000000000a'::uuid, '... its helper answers to its person');
select is((select boss_wake from public.messages where id = '40000000-0000-0000-0000-000000000007'), 'person', '... and the ask goes to her');
select is((select array_agg(user_id) from public.push_outbox where message_id = '40000000-0000-0000-0000-000000000007'),
  array['00000000-0000-0000-0000-00000000000a'::uuid], '... who is told');

select * from finish();
rollback;
