-- The organisation's plan (20261218900000_plan.sql, docs/plans/ongoing/roadmap.md PR 1): every member
-- reads their organisation's milestones and tasks, another organisation never does; nobody but the
-- engine writes them; a task names only its own organisation's agent and members; and a task given
-- to another agent is no longer told.
begin;
select plan(17);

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
insert into public.agents (id, org_id, name, ghost, department, slug) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Desarrollo', 'base', 'direccion', 'desarrollo'),
  ('30000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'Marketing', 'base', 'marketing', 'marketing'),
  ('30000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000002', 'Redes', 'redes', 'marketing', 'redes');

insert into public.plan_milestones (org_id, record_id, title, month, sha) values
  ('10000000-0000-0000-0000-000000000001', 'android-en-la-tienda', 'Android en la tienda', '2026-12', 's1'),
  ('10000000-0000-0000-0000-000000000002', 'feria', 'Feria', '2027-01', 's2');
insert into public.plan_tasks (id, org_id, record_id, title, state, owner_kind, owner_name, agent_id, person_id, milestone, agent_told_at, sha) values
  ('50000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'build', 'Build', 'doing', 'agent', 'desarrollo', '30000000-0000-0000-0000-000000000001', null, 'android-en-la-tienda', now(), 's3'),
  ('50000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'ficha', 'Ficha', 'todo', 'person', 'Beto', null, '00000000-0000-0000-0000-00000000000b', null, null, 's4'),
  ('50000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000002', 'stand', 'Stand', 'todo', null, null, null, null, null, null, 's5');

-- What the rows hold.
select throws_ok(
  $$ insert into public.plan_tasks (org_id, record_id, title, state, owner_kind, owner_name, agent_id, sha) values ('10000000-0000-0000-0000-000000000001', 'x', 'X', 'todo', 'agent', 'redes', '30000000-0000-0000-0000-000000000003', 'x') $$,
  '23503', null, 'a task names only an agent of its own organisation');
select throws_ok(
  $$ insert into public.plan_tasks (org_id, record_id, title, state, owner_kind, owner_name, person_id, sha) values ('10000000-0000-0000-0000-000000000001', 'x', 'X', 'todo', 'person', 'Carla', '00000000-0000-0000-0000-00000000000c', 'x') $$,
  '23503', null, '... and only a member of it');
select throws_ok(
  $$ insert into public.plan_tasks (org_id, record_id, title, state, owner_kind, owner_name, agent_id, sha) values ('10000000-0000-0000-0000-000000000001', 'x', 'X', 'todo', 'person', 'Ana', '30000000-0000-0000-0000-000000000001', 'x') $$,
  '23514', null, 'an agent is resolved only for an agent''s task');
select throws_ok(
  $$ insert into public.plan_tasks (org_id, record_id, title, state, sha) values ('10000000-0000-0000-0000-000000000001', 'x', 'X', 'hecha', 'x') $$,
  '23514', null, 'a task is in one of the three states');
select throws_ok(
  $$ insert into public.plan_milestones (org_id, record_id, title, month, sha) values ('10000000-0000-0000-0000-000000000001', 'android-en-la-tienda', 'Otra', '2026-12', 'x') $$,
  '23505', null, 'one row per file');
select throws_ok(
  $$ insert into public.plan_milestones (org_id, record_id, title, month, sha) values ('10000000-0000-0000-0000-000000000001', 'y', 'Y', '2026-13', 'x') $$,
  '23514', null, 'a milestone belongs to a month');

-- A task given to another agent is no longer told; one whose agent stays keeps it.
update public.plan_tasks set title = 'Build firmado' where id = '50000000-0000-0000-0000-000000000001';
select isnt((select agent_told_at from public.plan_tasks where id = '50000000-0000-0000-0000-000000000001'), null, 'a change that keeps the agent keeps it told');
update public.plan_tasks set owner_name = 'marketing', agent_id = '30000000-0000-0000-0000-000000000002' where id = '50000000-0000-0000-0000-000000000001';
select is((select agent_told_at from public.plan_tasks where id = '50000000-0000-0000-0000-000000000001'), null, 'a task given to another agent is not told yet');
update public.plan_tasks set agent_told_at = now() where id = '50000000-0000-0000-0000-000000000001';
delete from public.agents where id = '30000000-0000-0000-0000-000000000002';
select is(
  (select row(owner_name, agent_id, agent_told_at)::text from public.plan_tasks where id = '50000000-0000-0000-0000-000000000001'),
  '(marketing,,)',
  'an agent removed leaves its tasks with the name the file gives, and no agent to tell');
delete from public.memberships where user_id = '00000000-0000-0000-0000-00000000000b';
select is((select person_id from public.plan_tasks where id = '50000000-0000-0000-0000-000000000002'), null, 'a member who leaves leaves their tasks with their name only');
insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'member', 'Beto');

set local role authenticated;

-- Beto, a member who isn't an owner, reads his organisation's plan and writes none of it.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select is((select array_agg(record_id) from public.plan_milestones), array['android-en-la-tienda'], 'a member reads their organisation''s milestones');
select is((select array_agg(record_id order by record_id) from public.plan_tasks), array['build', 'ficha'], '... and its tasks');
select throws_ok(
  $$ insert into public.plan_tasks (org_id, record_id, title, state, sha) values ('10000000-0000-0000-0000-000000000001', 'mia', 'Mía', 'todo', 'x') $$,
  '42501', null, 'a member writes no task: the engine does, through the record');
select throws_ok($$ update public.plan_tasks set state = 'done' $$, '42501', null, '... changes none');
select throws_ok($$ delete from public.plan_milestones $$, '42501', null, '... and deletes no milestone');

-- Another organisation's owner sees none of it.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select is((select array_agg(record_id) from public.plan_milestones), array['feria'], 'another organisation''s owner reads only her own milestones');
select is((select array_agg(record_id) from public.plan_tasks), array['stand'], '... and her own tasks');

select * from finish();
rollback;
