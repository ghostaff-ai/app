-- Adjusting an agent that works (20261229100000_adjust_agent.sql, agent-builder.md slice 4): an owner changes its
-- fields and opens its one conversation with the main agent; a member and another organisation's owner change and
-- open nothing. New instructions are owed to the record.
begin;
select plan(32);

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
insert into public.agents (id, org_id, name, ghost, department, member_default, is_main, task, description) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Dirección', 'secretaria', 'direccion', 'talk', true, null, null),
  ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002', 'Dirección', 'secretaria', 'direccion', 'talk', true, null, null),
  ('20000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', 'Facturas', 'finanzas', 'finanzas', 'talk', false, 'Lees las facturas.', 'Lleva las facturas');
insert into public.agents (id, org_id, name, ghost, department, runner, slug, job_project, job_region, job_name, job_identity) values
  ('20000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000001', 'Antiguo', 'base', 'producto', 'ordago_job', 'antiguo', 'ordago-agents', 'europe-west1', 'ordago-antiguo', 'ordago-antiguo@ordago-agents.iam.gserviceaccount.com');
select public.agent_chat('20000000-0000-0000-0000-000000000003');
create temporary table ids (name text primary key, id uuid) on commit drop;
grant all on ids to authenticated;

set local role authenticated;

-- A member who talks to it, and another organisation's owner.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select throws_ok($$ select public.update_agent('20000000-0000-0000-0000-000000000003', '{"task": "Otra cosa"}') $$, '42501', null, 'a member changes no agent');
select throws_ok($$ select public.adjust_agent('20000000-0000-0000-0000-000000000003') $$, '42501', null, '... and opens no conversation to adjust it');
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select throws_ok($$ select public.update_agent('20000000-0000-0000-0000-000000000003', '{"task": "Otra cosa"}') $$, '42501', null, 'another organisation''s owner changes nothing');
select throws_ok($$ select public.adjust_agent('20000000-0000-0000-0000-000000000003') $$, '42501', null, '... and opens nothing');

-- Ana changes it.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select lives_ok($$ select public.update_agent('20000000-0000-0000-0000-000000000003', '{"name": " Cobros ", "department": "legal"}') $$, 'an owner changes some fields');
select results_eq(
  $$ select name, ghost, department, description, task, task_unwritten from public.agents where id = '20000000-0000-0000-0000-000000000003' $$,
  $$ values ('Cobros'::text, 'finanzas'::text, 'legal'::text, 'Lleva las facturas'::text, 'Lees las facturas.'::text, false) $$,
  'only those change, and the record is owed nothing');
select is((select title from public.threads where agent_id = '20000000-0000-0000-0000-000000000003' and kind = 'agent'), 'Cobros', 'its chat takes its new name');
select lives_ok($$ select public.update_agent('20000000-0000-0000-0000-000000000003', '{"task": "Lees las facturas."}') $$, 'the same instructions again');
select is((select task_unwritten from public.agents where id = '20000000-0000-0000-0000-000000000003'), false, '... owe the record nothing');
select lives_ok($$ select public.update_agent('20000000-0000-0000-0000-000000000003', '{"task": "Lees las facturas y avisas.", "description": null}') $$, 'new instructions, and its line cleared');
select results_eq(
  $$ select task, task_unwritten, description from public.agents where id = '20000000-0000-0000-0000-000000000003' $$,
  $$ values ('Lees las facturas y avisas.'::text, true, null::text) $$,
  '... which are owed to the record');

select throws_ok($$ select public.update_agent('20000000-0000-0000-0000-000000000003', '{}') $$, '22023', null, 'an empty change is refused');
select throws_ok($$ select public.update_agent('20000000-0000-0000-0000-000000000003', '{"runner": "ghostaff"}') $$, '22023', null, 'a field that is not one of them is refused');
select throws_ok($$ select public.update_agent('20000000-0000-0000-0000-000000000003', '{"task": "  "}') $$, '22023', null, 'instructions are never emptied');
select throws_ok($$ select public.update_agent('20000000-0000-0000-0000-000000000003', '{"task": null}') $$, '22023', null, '... nor set to null');
select throws_ok($$ select public.update_agent('20000000-0000-0000-0000-000000000003', '{"name": ""}') $$, '22023', null, 'a name is never emptied');
select throws_ok($$ select public.update_agent('20000000-0000-0000-0000-000000000003', '{"ghost": "dragon"}') $$, '23514', null, 'a ghost there isn''t is refused');
select throws_ok($$ select public.update_agent('20000000-0000-0000-0000-000000000004', '{"task": "Otra"}') $$, '22023', null, 'a job of the old engine is defined where it runs');
select lives_ok($$ select public.update_agent('20000000-0000-0000-0000-000000000001', '{"task": "Contestas corto."}') $$, 'the main agent takes instructions');
select throws_ok($$ select public.update_agent('20000000-0000-0000-0000-000000000001', '{"name": "Jefa"}') $$, '22023', null, '... and keeps its name');

-- The conversation to adjust it: one, for every owner.
insert into ids select 'draft', id from public.adjust_agent('20000000-0000-0000-0000-000000000003');
insert into ids select 'thread', thread_id from public.agent_drafts where id = (select id from ids where name = 'draft');
select results_eq(
  $$ select d.status, d.agent_id, t.kind, t.agent_id, t.title from public.agent_drafts d join public.threads t on t.id = d.thread_id where d.id = (select id from ids where name = 'draft') $$,
  $$ values ('started'::text, '20000000-0000-0000-0000-000000000003'::uuid, 'draft'::text, '20000000-0000-0000-0000-000000000001'::uuid, 'Ajustar a Cobros'::text) $$,
  'an agent with no conversation gets one, with the main agent');
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000d", "role": "authenticated"}';
select is((select id from public.adjust_agent('20000000-0000-0000-0000-000000000003')), (select id from ids where name = 'draft'), 'another owner opens the same one');
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select is((select count(*) from public.threads where id = (select id from ids where name = 'thread')), 0::bigint, 'a member does not see it');

-- One made in «Nuevo agente» goes on in the conversation it was made in.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
insert into ids select 'made', id from public.create_agent_draft('10000000-0000-0000-0000-000000000001', 'Uno para las redes');
select public.update_agent_draft((select id from ids where name = 'made'), '{"name": "Redes", "task": "Publicas."}');
insert into ids select 'agent', id from public.start_agent_draft((select id from ids where name = 'made'));
select is((select id from public.adjust_agent((select id from ids where name = 'agent'))), (select id from ids where name = 'made'), 'an agent made by talking is adjusted where it was made');

select throws_ok($$ select public.adjust_agent('20000000-0000-0000-0000-000000000001') $$, '22023', null, 'the main agent is adjusted in its own chat');
select throws_ok($$ select public.adjust_agent('20000000-0000-0000-0000-000000000004') $$, '22023', null, 'a job of the old engine is not');
select throws_ok($$ select public.adjustable_agent('20000000-0000-0000-0000-000000000003') $$, '42501', null, 'the check itself is nobody''s to call');
select throws_ok($$ select public.settle_agent_instructions('20000000-0000-0000-0000-000000000003', 'x', 'y') $$, '42501', null, '... nor settling its instructions, the engine''s');
set local role anon;
select throws_ok($$ select public.update_agent('20000000-0000-0000-0000-000000000003', '{"task": "x"}') $$, '42501', null, 'nobody signed out changes an agent');

-- The sync settles the text it read, never one approved meanwhile.
set local role service_role;
select is(public.settle_agent_instructions('20000000-0000-0000-0000-000000000003', 'Lees las facturas.', 'Lees las facturas.'), false, 'a text approved since the sync read the row is not settled over');
select results_eq(
  $$ select task, task_unwritten from public.agents where id = '20000000-0000-0000-0000-000000000003' $$,
  $$ values ('Lees las facturas y avisas.'::text, true) $$,
  '... and stays owed');
select is(public.settle_agent_instructions('20000000-0000-0000-0000-000000000003', 'Lees las facturas y avisas.', 'Lees las facturas y avisas.'), true, 'the text it read is');

select * from finish();
rollback;
