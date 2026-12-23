-- The code repos an organisation's plan reads (20261223980000_plan_sources.sql,
-- docs/plans/ongoing/plan-sees-the-work.md, slice 1): every member reads their organisation's sources,
-- another organisation never does; nobody but the engine writes them; a source starts hidden; and a
-- task mirrored from a repo names its repo, its plan file and its stage, all three or none.
begin;
select plan(18);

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

insert into public.plan_sources (org_id, repo) values
  ('10000000-0000-0000-0000-000000000001', 'panaderia/web'),
  ('10000000-0000-0000-0000-000000000002', 'taller/app');

-- What the rows hold.
select is(
  (select row(plans_dir, shown, head_sha, mirrored_at)::text from public.plan_sources where repo = 'panaderia/web'),
  '(docs/plans,f,,)',
  'a source starts hidden, reading docs/plans, with nothing mirrored');
select throws_ok(
  $$ insert into public.plan_sources (org_id, repo) values ('10000000-0000-0000-0000-000000000001', 'panaderia') $$,
  '23514', null, 'a repo is named owner/name');
select throws_ok(
  $$ insert into public.plan_sources (org_id, repo) values ('10000000-0000-0000-0000-000000000001', 'panaderia/web') $$,
  '23505', null, 'a repo is a source once per organisation');

-- A mirrored task.
select lives_ok(
  $$ insert into public.plan_tasks (org_id, record_id, title, state, sha, source_repo, source_plan, source_stage) values
       ('10000000-0000-0000-0000-000000000001', 'horno', 'Horno', 'todo', 's1', 'panaderia/web', 'horno', 'ready'),
       ('10000000-0000-0000-0000-000000000001', 'a-mano', 'A mano', 'todo', 's2', null, null, null),
       ('10000000-0000-0000-0000-000000000001', 'otra-a-mano', 'Otra a mano', 'todo', 's3', null, null, null) $$,
  'a task names its source whole, or none');
select throws_ok(
  $$ insert into public.plan_tasks (org_id, record_id, title, state, sha, source_plan, source_stage) values ('10000000-0000-0000-0000-000000000001', 'x', 'X', 'todo', 'x', 'x', 'ready') $$,
  '23514', null, '... not without its repo');
select throws_ok(
  $$ insert into public.plan_tasks (org_id, record_id, title, state, sha, source_repo, source_stage) values ('10000000-0000-0000-0000-000000000001', 'x', 'X', 'todo', 'x', 'panaderia/web', 'ready') $$,
  '23514', null, '... not without its plan');
select throws_ok(
  $$ insert into public.plan_tasks (org_id, record_id, title, state, sha, source_repo, source_plan) values ('10000000-0000-0000-0000-000000000001', 'x', 'X', 'todo', 'x', 'panaderia/web', 'x') $$,
  '23514', null, '... not without its stage');
select throws_ok(
  $$ insert into public.plan_tasks (org_id, record_id, title, state, sha, source_repo, source_plan, source_stage) values ('10000000-0000-0000-0000-000000000001', 'x', 'X', 'todo', 'x', 'panaderia/web', 'Con Espacios', 'ready') $$,
  '23514', null, 'a plan''s name is a record id');
select throws_ok(
  $$ insert into public.plan_tasks (org_id, record_id, title, state, sha, source_repo, source_plan, source_stage) values ('10000000-0000-0000-0000-000000000001', 'x', 'X', 'todo', 'x', 'panaderia/web', 'x', 'done') $$,
  '23514', null, 'a plan is in ideas, ready or ongoing, or retirado');
select lives_ok(
  $$ insert into public.plan_tasks (org_id, record_id, title, state, sha, source_repo, source_plan, source_stage) values
       ('10000000-0000-0000-0000-000000000001', 'i', 'I', 'todo', 'i', 'panaderia/web', 'i', 'ideas'),
       ('10000000-0000-0000-0000-000000000001', 'o', 'O', 'doing', 'o', 'panaderia/web', 'o', 'ongoing'),
       ('10000000-0000-0000-0000-000000000001', 'r', 'R', 'done', 'r', 'panaderia/web', 'r', 'retirado'),
       ('10000000-0000-0000-0000-000000000002', 'horno', 'Horno', 'todo', 'h', 'panaderia/web', 'horno', 'ready') $$,
  '... each of the four; another organisation may mirror the same plan');
select throws_ok(
  $$ insert into public.plan_tasks (org_id, record_id, title, state, sha, source_repo, source_plan, source_stage) values ('10000000-0000-0000-0000-000000000001', 'horno-2', 'Horno', 'todo', 'x', 'panaderia/web', 'horno', 'ongoing') $$,
  '23505', null, 'one task per plan of a repo');

set local role authenticated;

-- Beto, a member who isn't an owner, reads his organisation's sources and writes none.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select is((select array_agg(repo) from public.plan_sources), array['panaderia/web'], 'a member reads their organisation''s sources');
select throws_ok(
  $$ insert into public.plan_sources (org_id, repo) values ('10000000-0000-0000-0000-000000000001', 'panaderia/mia') $$,
  '42501', null, 'a member writes no source: the engine does');
select throws_ok($$ update public.plan_sources set shown = true $$, '42501', null, '... shows none');
select throws_ok($$ delete from public.plan_sources $$, '42501', null, '... and deletes none');

-- Another organisation's owner sees none of it.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select is((select array_agg(repo) from public.plan_sources), array['taller/app'], 'another organisation''s owner reads only her own sources');
select throws_ok($$ update public.plan_sources set shown = true $$, '42501', null, '... and writes none');

set local role anon;
select throws_ok($$ select * from public.plan_sources $$, '42501', null, 'nobody signed out reads them');

select * from finish();
rollback;
