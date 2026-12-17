-- An agent answers to another agent (20261218000000_agents_under_agents.sql): only its organisation's owners set it,
-- to an agent of the same organisation, never itself or a loop; its person is its boss's, worked out; it can't be
-- hidden from that person; a decision of its that falls due tells that person; and an agent that goes leaves its
-- helpers to whoever it answered to.
begin;
select plan(23);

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

-- Dirección answers to Bea; Correo and Archivo will sit under it, one under the other.
insert into public.agents (id, org_id, name, ghost, department, member_default, created_by, reports_to) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Dirección', 'base', 'direccion', 'talk', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b'),
  ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'Correo', 'base', 'direccion', 'talk', '00000000-0000-0000-0000-00000000000a', null),
  ('20000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', 'Archivo', 'base', 'direccion', 'talk', '00000000-0000-0000-0000-00000000000a', null),
  ('20000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000002', 'Taller', 'base', 'direccion', 'talk', '00000000-0000-0000-0000-00000000000c', null);
insert into public.agents (id, org_id, name, ghost, department, member_default, created_by, runner, job_project, job_region, job_name, job_identity) values
  ('20000000-0000-0000-0000-000000000006', '10000000-0000-0000-0000-000000000001', 'Releaser', 'base', 'producto', 'talk', '00000000-0000-0000-0000-00000000000a',
   'ordago_job', 'ordago-agents', 'europe-west1', 'ordago-releaser', 'ordago-releaser@ordago-agents.iam.gserviceaccount.com');

insert into public.device_tokens (user_id, token, platform, bundle_id, time_zone) values
  ('00000000-0000-0000-0000-00000000000b', 'tok-bea', 'android', 'ai.ghostaff.app.dev', 'Europe/Madrid');

select throws_ok($$ insert into public.agents (org_id, name, ghost, department, reports_to, reports_to_agent) values
    ('10000000-0000-0000-0000-000000000001', 'Doble', 'base', 'direccion', '00000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-000000000001') $$,
  '23514', null, 'never a person and an agent at once');
select throws_ok($$ update public.agents set reports_to = null, reports_to_agent = id where id = '20000000-0000-0000-0000-000000000002' $$,
  '23514', null, 'never itself, even written directly');

set local role authenticated;

-- Bea, a member.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select throws_ok($$ select public.set_agent_reports_to_agent('20000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000001') $$,
  '42501', null, 'a member cannot choose');

-- Ola, owner of another organisation.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select throws_ok($$ select public.set_agent_reports_to_agent('20000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000001') $$,
  '42501', null, 'another organisation''s owner cannot touch it');
select throws_ok($$ select public.set_agent_reports_to_agent('20000000-0000-0000-0000-000000000004', '20000000-0000-0000-0000-000000000001') $$,
  '22023', 'that agent is not of this organisation', '... nor put their agent under ours');

-- Ana, owner of the bakery.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select throws_ok($$ select public.set_agent_reports_to_agent('20000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000004') $$,
  '22023', 'that agent is not of this organisation', 'never under another organisation''s agent');
select throws_ok($$ select public.set_agent_reports_to_agent('20000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000002') $$,
  '22023', 'an agent cannot answer to itself', 'never itself');
select throws_ok($$ select public.set_agent_reports_to_agent('20000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000006') $$,
  '22023', 'a job agent cannot look after another agent', 'never under a job agent, which has no turn in a chat');
select lives_ok($$ select public.set_agent_reports_to_agent('20000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000001') $$,
  'an owner puts Correo under Dirección');
select lives_ok($$ select public.set_agent_reports_to_agent('20000000-0000-0000-0000-000000000003', '20000000-0000-0000-0000-000000000002') $$,
  '... and Archivo under Correo');
select throws_ok($$ select public.set_agent_reports_to_agent('20000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000003') $$,
  '22023', 'that agent answers to this one: it would be a loop', 'never a loop, however long');

reset role;
select is((select reports_to_agent from public.agents where id = '20000000-0000-0000-0000-000000000002'),
  '20000000-0000-0000-0000-000000000001'::uuid, 'Correo''s boss is stored');
select is((select reports_to from public.agents where id = '20000000-0000-0000-0000-000000000002'),
  null, '... and it has no person of its own');
select is(public.agent_person('20000000-0000-0000-0000-000000000003'),
  '00000000-0000-0000-0000-00000000000b'::uuid, 'a helper''s person is the one at the top, two levels up');
select is(public.agent_person('20000000-0000-0000-0000-000000000004'), '00000000-0000-0000-0000-00000000000c'::uuid, 'an agent with a person of its own is its own top');

-- Bea is at the top of Correo's chain: it cannot be hidden from her.
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select throws_ok($$ select public.set_agent_access('20000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-00000000000b', 'none') $$,
  '22023', null, 'a helper cannot be hidden from the person at its top');
reset role;

-- A helper's decision due tomorrow tells its person, though she follows nothing of it.
insert into public.decisions (org_id, agent_id, record_id, source_path, area, kind, question, context, proposed_by, created_on, due_on) values
  ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000003', 'archivar', 'por-decidir/archivar.yaml',
   'direccion', 'archivo', '¿Archivo esto?', 'ctx', 'archivo', '2026-12-17', (now() at time zone 'Europe/Madrid')::date + 1);
select is(public.queue_due_decisions(), 1, 'the helper''s decision due tomorrow is queued');
select is((select array_agg(user_id) from public.push_outbox where collapse_id like 'due:%'),
  array['00000000-0000-0000-0000-00000000000b'::uuid], '... and it reaches the person at the top');

-- Choosing a person takes the agent back from its boss.
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select lives_ok($$ select public.set_agent_reports_to('20000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-00000000000a') $$,
  'an owner gives Archivo a person again');
reset role;
select is((select reports_to_agent from public.agents where id = '20000000-0000-0000-0000-000000000003'),
  null, '... and it has no boss any more');

-- Correo goes: Archivo, back under it, answers to Dirección.
update public.agents set reports_to = null, reports_to_agent = '20000000-0000-0000-0000-000000000002' where id = '20000000-0000-0000-0000-000000000003';
delete from public.agents where id = '20000000-0000-0000-0000-000000000002';
select is((select reports_to_agent from public.agents where id = '20000000-0000-0000-0000-000000000003'),
  '20000000-0000-0000-0000-000000000001'::uuid, 'an agent that goes leaves its helper to its own boss');
-- Dirección goes: Archivo answers to Dirección's person.
delete from public.agents where id = '20000000-0000-0000-0000-000000000001';
select is((select reports_to from public.agents where id = '20000000-0000-0000-0000-000000000003'),
  '00000000-0000-0000-0000-00000000000b'::uuid, '... or to its person, when it had no boss');

-- A new agent made under a boss gets no person by default.
insert into public.agents (id, org_id, name, ghost, department, member_default, created_by, reports_to_agent) values
  ('20000000-0000-0000-0000-000000000005', '10000000-0000-0000-0000-000000000001', 'Nuevo', 'base', 'direccion', 'talk', '00000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-000000000003');
select is((select reports_to from public.agents where id = '20000000-0000-0000-0000-000000000005'), null,
  'an agent made under a boss gets no person of its own');

select * from finish();
rollback;
