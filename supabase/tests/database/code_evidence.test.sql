-- What the engine reads of a source's GitHub repo (20261225200000_code_evidence.sql and
-- 20261227100001_plan_sources_settle.sql, docs/plans/ongoing/plan-sees-the-work.md, slices 1 and 2): the commits,
-- pull requests and road runs, which every member reads of their organisation and another organisation never does;
-- nobody but the engine writes them, and they go with their source. A mirrored task's phase (code_phase) is none
-- without linked code, the branch's name while any linked commit hasn't arrived, and the environment's once all have.
begin;
select plan(85);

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
  ('10000000-0000-0000-0000-000000000001', 'panaderia/app'),
  ('10000000-0000-0000-0000-000000000002', 'panaderia/web');

-- What a source holds of its settings and of what the engine saw.
select is(
  (select row(branch, roads, done_env, head_branch)::text from public.plan_sources where org_id = '10000000-0000-0000-0000-000000000001' and repo = 'panaderia/web'),
  '(,,beta,)',
  'a source reads the default branch, its roads not set, arriving at beta, and nothing seen yet');
select throws_ok(
  $$ update public.plan_sources set done_env = 'Beta' $$, '23514', null, 'an environment is named in lower case');
select throws_ok($$ update public.plan_sources set done_env = '' $$, '23514', null, '... not empty');
select throws_ok($$ update public.plan_sources set done_env = repeat('a', 41) $$, '23514', null, '... nor longer than 40');
select throws_ok($$ update public.plan_sources set roads = '{}' $$, '23514', null, 'roads are a list');
select lives_ok(
  $$ update public.plan_sources set roads = '[]' where repo = 'panaderia/web' and org_id = '10000000-0000-0000-0000-000000000002' $$,
  '... an empty one too: nothing deploys');
select is(
  (select roads from public.plan_sources where repo = 'panaderia/web' and org_id = '10000000-0000-0000-0000-000000000002'),
  '[]'::jsonb,
  '... kept apart from roads not set');
select is(
  (select row(evidence_failures, evidence_failed_at)::text from public.plan_sources where org_id = '10000000-0000-0000-0000-000000000001' and repo = 'panaderia/web'),
  '(0,)',
  'a source''s evidence has not failed at first');
select throws_ok($$ update public.plan_sources set evidence_failures = 1 $$, '23514', null, 'a failure has its time');
select throws_ok($$ update public.plan_sources set evidence_failed_at = now() $$, '23514', null, '... and no failure has none');
select throws_ok($$ update public.plan_sources set evidence_failures = -1, evidence_failed_at = now() $$, '23514', null, '... nor fewer than none');
select lives_ok(
  $$ update public.plan_sources set evidence_failures = 3, evidence_failed_at = now() where repo = 'panaderia/app' $$,
  'the engine counts the failures in a row and when the last was');
select is(
  (select row(mirror_failures, mirror_failed_at, walk_stuck_sha, walk_stuck_failures)::text from public.plan_sources where org_id = '10000000-0000-0000-0000-000000000001' and repo = 'panaderia/web'),
  '(0,,,0)',
  'a source''s mirror has not failed and its walk is stuck nowhere at first');
select throws_ok($$ update public.plan_sources set mirror_failures = 1 $$, '23514', null, 'a failure to mirror has its time');
select throws_ok($$ update public.plan_sources set mirror_failed_at = now() $$, '23514', null, '... and no failure has none');
select throws_ok($$ update public.plan_sources set mirror_failures = -1, mirror_failed_at = now() $$, '23514', null, '... nor fewer than none');
select lives_ok(
  $$ update public.plan_sources set mirror_failures = 2, mirror_failed_at = now() where repo = 'panaderia/app' $$,
  'the engine counts the failures to mirror in a row and when the last was');
select throws_ok($$ update public.plan_sources set walk_stuck_failures = 1 $$, '23514', null, 'a failure to read a commit says which commit');
select throws_ok($$ update public.plan_sources set walk_stuck_sha = 'c9' $$, '23514', null, '... a stuck commit has failed');
select throws_ok($$ update public.plan_sources set walk_stuck_sha = 'c9', walk_stuck_failures = -1 $$, '23514', null, '... and no fewer than no times');
select lives_ok(
  $$ update public.plan_sources set walk_stuck_sha = 'c9', walk_stuck_failures = 2 where repo = 'panaderia/app' $$,
  'the engine keeps the commit its walk is stuck on and how many syncs failed on it');
select throws_ok($$ update public.plan_sources set branch = '' $$, '23514', null, 'a branch is named');
select throws_ok($$ update public.plan_sources set branch = 'mi rama' $$, '23514', null, '... without spaces');
select throws_ok($$ update public.plan_sources set branch = 'a..b' $$, '23514', null, '... nor «..»');
select throws_ok($$ update public.plan_sources set branch = 'refs/heads/main' $$, '23514', null, '... by its name, not its ref');
select throws_ok($$ update public.plan_sources set branch = '/main' $$, '23514', null, '... nor from «/»');
select lives_ok(
  $$ update public.plan_sources set branch = 'release/1.0' where repo = 'panaderia/app' $$,
  'a branch''s name may hold slashes and dots');
update public.plan_sources set branch = null where repo = 'panaderia/app';
select lives_ok(
  $$ update public.plan_sources set done_env = 'pre-prod-2', roads = '[{"name":"web","workflow":"web.yml","paths":["apps/web/"]}]' where repo = 'panaderia/app' $$,
  'a list of roads is taken, and an environment named with hyphens and digits');

-- The evidence of one organisation and of the other.
insert into public.code_commits (org_id, repo, sha, seq, committed_at, author, message) values
  ('10000000-0000-0000-0000-000000000001', 'panaderia/web', 'c1', 1, now(), 'Ana', 'feat: horno'),
  ('10000000-0000-0000-0000-000000000002', 'panaderia/web', 'c1', 1, now(), 'Carla', 'feat: torno');
insert into public.code_pulls (org_id, repo, number, title, head_sha, plans, open, updated_at) values
  ('10000000-0000-0000-0000-000000000001', 'panaderia/web', 7, 'Horno', 'h7', '{horno}', true, now()),
  ('10000000-0000-0000-0000-000000000002', 'panaderia/web', 7, 'Torno', 'h7', '{torno}', true, now());
insert into public.code_roads (org_id, repo, road, sha, seq, run_id, run_at) values
  ('10000000-0000-0000-0000-000000000001', 'panaderia/web', 'web', 'c1', 1, 100, now()),
  ('10000000-0000-0000-0000-000000000002', 'panaderia/web', 'web', 'c1', 1, 100, now());

select is(
  (select row(pr, plans, reached_at)::text from public.code_commits where org_id = '10000000-0000-0000-0000-000000000001' and sha = 'c1'),
  '(,{},)',
  'a commit is linked to no plan and has not arrived until the engine says');
select hasnt_column(
  'public', 'code_commits', 'roads',
  '... and keeps no roads: those that apply to it are worked out from its paths when it is judged');
select is(
  (select paths from public.code_commits where org_id = '10000000-0000-0000-0000-000000000001' and sha = 'c1'),
  null::text[],
  '... and its files are not read');
update public.code_commits set paths = '{}' where org_id = '10000000-0000-0000-0000-000000000001' and sha = 'c1';
select is(
  (select paths from public.code_commits where org_id = '10000000-0000-0000-0000-000000000001' and sha = 'c1'),
  '{}'::text[],
  '... while one that changed no code keeps an empty list');
select throws_ok(
  $$ insert into public.code_commits (org_id, repo, sha, seq, committed_at, author, message) values ('10000000-0000-0000-0000-000000000001', 'panaderia/web', 'c1', 2, now(), 'Ana', 'x') $$,
  '23505', null, 'a commit is stored once per source');
select throws_ok(
  $$ insert into public.code_commits (org_id, repo, sha, seq, committed_at, author, message) values ('10000000-0000-0000-0000-000000000001', 'panaderia/web', 'c2', 1, now(), 'Ana', 'x') $$,
  '23505', null, '... and each has its own place on the branch');
select throws_ok(
  $$ insert into public.code_commits (org_id, repo, sha, seq, committed_at, author, message) values ('10000000-0000-0000-0000-000000000001', 'panaderia/web', 'c2', 2, now(), 'Ana', repeat('x', 201)) $$,
  '23514', null, 'a commit keeps at most 200 characters of its message');
select throws_ok(
  $$ insert into public.code_commits (org_id, repo, sha, seq, committed_at, author, message) values ('10000000-0000-0000-0000-000000000001', 'panaderia/web', 'c2', 0, now(), 'Ana', 'x') $$,
  '23514', null, 'a commit''s place on the branch counts from 1');
select throws_ok(
  $$ insert into public.code_commits (org_id, repo, sha, seq, committed_at, author, message, pr) values ('10000000-0000-0000-0000-000000000001', 'panaderia/web', 'c2', 2, now(), 'Ana', 'x', 0) $$,
  '23514', null, '... as a pull request''s number');
select throws_ok(
  $$ insert into public.code_pulls (org_id, repo, number, title, head_sha, open, updated_at) values ('10000000-0000-0000-0000-000000000001', 'panaderia/web', 0, 'x', 'x', true, now()) $$,
  '23514', null, '... a stored pull request''s too');
select throws_ok(
  $$ insert into public.code_roads (org_id, repo, road, sha, seq, run_id, run_at) values ('10000000-0000-0000-0000-000000000001', 'panaderia/web', 'cero', 'x', 0, 1, now()) $$,
  '23514', null, '... and the place a road was proved at');
select lives_ok(
  $$ insert into public.code_pulls (org_id, repo, number, title, head_sha, open, updated_at) values ('10000000-0000-0000-0000-000000000001', 'panaderia/web', 8, 'Sin plan', 'h8', true, now()) $$,
  'a pull request is stored linked to no plan unless said');
select is(
  (select plans from public.code_pulls where org_id = '10000000-0000-0000-0000-000000000001' and number = 8),
  '{}'::text[],
  '... with no plans');
delete from public.code_pulls where org_id = '10000000-0000-0000-0000-000000000001' and number = 8;
select is(
  (select indexdef ~ '\(org_id, repo, seq\) WHERE \(reached_at IS NULL\)' from pg_indexes where schemaname = 'public' and indexname = 'code_commits_pending'),
  true,
  'the commits not in beta yet are found by an index of their own');
select throws_ok(
  $$ insert into public.code_commits (org_id, repo, sha, seq, committed_at, author, message) values ('10000000-0000-0000-0000-000000000001', 'panaderia/otra', 'c2', 2, now(), 'Ana', 'x') $$,
  '23503', null, 'a commit is of a source');
select throws_ok(
  $$ insert into public.code_pulls (org_id, repo, number, title, head_sha, plans, open, updated_at) values ('10000000-0000-0000-0000-000000000001', 'panaderia/otra', 8, 'x', 'x', '{x}', true, now()) $$,
  '23503', null, '... as a pull request');
select throws_ok(
  $$ insert into public.code_roads (org_id, repo, road, sha, seq, run_id, run_at) values ('10000000-0000-0000-0000-000000000001', 'panaderia/otra', 'web', 'x', 1, 1, now()) $$,
  '23503', null, '... and a road''s run');
select lives_ok(
  $$ insert into public.code_commits (org_id, repo, sha, seq, committed_at, author, message) values ('10000000-0000-0000-0000-000000000001', 'panaderia/web', 'c3', 9, now(), null, 'x') $$,
  'a commit may have no author, when GitHub gives none');
select lives_ok(
  $$ insert into public.code_roads (org_id, repo, road, judged_at) values ('10000000-0000-0000-0000-000000000001', 'panaderia/web', 'app', now()) $$,
  'a road is kept judged before any run proved it');
select throws_ok(
  $$ insert into public.code_roads (org_id, repo, road, sha, judged_at) values ('10000000-0000-0000-0000-000000000001', 'panaderia/web', 'engine', 'c1', now()) $$,
  '23514', null, '... but a run that proved it is kept whole');
select is(
  (select row(failures, failed_at)::text from public.code_roads where org_id = '10000000-0000-0000-0000-000000000001' and road = 'app'),
  '(0,)',
  'a road''s runs have not failed to be read at first');
select throws_ok($$ update public.code_roads set failures = 1 $$, '23514', null, 'a road''s failure has its time');
select throws_ok($$ update public.code_roads set failed_at = now() $$, '23514', null, '... and no failure has none');
select throws_ok($$ update public.code_roads set failures = -1, failed_at = now() $$, '23514', null, '... nor fewer than none');
select lives_ok(
  $$ update public.code_roads set failures = 4, failed_at = now() where org_id = '10000000-0000-0000-0000-000000000001' and road = 'app' $$,
  'each road counts its own failures');

-- A task's phase. «horno» has two linked commits, one arrived and one not; «masa» none.
insert into public.plan_tasks (org_id, record_id, title, state, sha, source_repo, source_plan, source_stage) values
  ('10000000-0000-0000-0000-000000000001', 'horno', 'Horno', 'doing', 's1', 'panaderia/web', 'horno', 'ongoing'),
  ('10000000-0000-0000-0000-000000000001', 'masa', 'Masa', 'todo', 's2', 'panaderia/web', 'masa', 'ready'),
  ('10000000-0000-0000-0000-000000000001', 'a-mano', 'A mano', 'todo', 's3', null, null, null),
  ('10000000-0000-0000-0000-000000000002', 'horno', 'Horno', 'todo', 's4', 'panaderia/web', 'horno', 'ready');
update public.plan_sources set head_branch = 'develop';
update public.plan_sources set done_env = 'pruebas' where org_id = '10000000-0000-0000-0000-000000000002';

create function pg_temp.phase(org int, task text) returns text language sql as $f$
  select public.code_phase(t) from public.plan_tasks t
   where t.org_id = ('10000000-0000-0000-0000-00000000000' || org)::uuid and t.record_id = task
$f$;

select is(pg_temp.phase(1, 'horno'), null, 'no phase without linked code: a commit of no plan is none');
insert into public.code_commits (org_id, repo, sha, seq, committed_at, author, message, plans, reached_at) values
  ('10000000-0000-0000-0000-000000000001', 'panaderia/web', 'h1', 2, now(), 'Ana', 'x', '{otro,horno}', now()),
  ('10000000-0000-0000-0000-000000000001', 'panaderia/web', 'h2', 3, now(), 'Ana', 'x', '{horno}', null),
  -- The same plan's name in another repo, and in another organisation, says nothing of this task.
  ('10000000-0000-0000-0000-000000000001', 'panaderia/app', 'm1', 1, now(), 'Ana', 'x', '{masa,horno}', null),
  ('10000000-0000-0000-0000-000000000002', 'panaderia/web', 'm1', 2, now(), 'Carla', 'x', '{masa,horno}', now());
select is(pg_temp.phase(1, 'horno'), 'develop', 'the branch''s name while a linked commit has not arrived');
update public.plan_sources set head_branch = null where org_id = '10000000-0000-0000-0000-000000000001' and repo = 'panaderia/web';
select is(pg_temp.phase(1, 'horno'), null, '... none before the engine has read a branch');
update public.plan_sources set head_branch = 'develop' where org_id = '10000000-0000-0000-0000-000000000001' and repo = 'panaderia/web';
select is(pg_temp.phase(1, 'masa'), null, '... another repo''s or organisation''s commits are not its own');
select is(pg_temp.phase(1, 'a-mano'), null, 'a task of the plan''s own has no phase');
select is(pg_temp.phase(2, 'horno'), 'pruebas', 'each organisation''s task goes by its own source and commits');
update public.code_commits set reached_at = now() where org_id = '10000000-0000-0000-0000-000000000001' and sha = 'h2';
select is(pg_temp.phase(1, 'horno'), 'beta', 'the environment''s name once every linked commit has arrived');

select ok(not has_function_privilege('anon', 'public.code_phase(public.plan_tasks)', 'execute'), 'nobody signed out asks a phase');

-- A member reads a mirrored task, and so its phase, once its source is shown.
update public.plan_sources set shown = true;
set local role authenticated;

-- Beto, a member who isn't an owner, reads his organisation's evidence and writes none.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select is((select array_agg(distinct author) from public.code_commits where author is not null), array['Ana'], 'a member reads their organisation''s commits');
select is((select array_agg(title) from public.code_pulls), array['Horno'], '... and pull requests');
select is((select count(*)::int from public.code_roads), 2, '... and roads');
select is(pg_temp.phase(1, 'horno'), 'beta', '... and may ask a task''s phase');
select is(
  (select row(s.mirror_failures, s.walk_stuck_sha, s.walk_stuck_failures, r.failures, c.paths)::text
     from public.plan_sources s
     join public.code_roads r using (org_id, repo)
     join public.code_commits c using (org_id, repo)
    where s.repo = 'panaderia/web' and r.road = 'app' and c.sha = 'c1'),
  '(0,,0,4,{})',
  '... and sees how the engine''s reading goes');
select throws_ok(
  $$ insert into public.code_commits (org_id, repo, sha, seq, committed_at, author, message) values ('10000000-0000-0000-0000-000000000001', 'panaderia/web', 'm', 9, now(), 'Beto', 'x') $$,
  '42501', null, 'a member writes no commit: the engine does');
select throws_ok($$ update public.code_commits set reached_at = now() $$, '42501', null, '... changes none');
select throws_ok(
  $$ update public.plan_sources set evidence_failures = 0, evidence_failed_at = null $$,
  '42501', null, '... and forgets no source''s failures: the engine does');
select throws_ok(
  $$ update public.plan_sources set mirror_failures = 0, mirror_failed_at = null, walk_stuck_sha = null, walk_stuck_failures = 0 $$,
  '42501', null, '... neither the mirror''s nor the walk''s');
select throws_ok($$ update public.code_roads set failures = 0, failed_at = null $$, '42501', null, '... nor a road''s');
select throws_ok($$ update public.code_commits set paths = null $$, '42501', null, '... and no commit''s paths');
select throws_ok($$ delete from public.code_commits $$, '42501', null, '... and deletes none');
select throws_ok(
  $$ insert into public.code_pulls (org_id, repo, number, title, head_sha, plans, open, updated_at) values ('10000000-0000-0000-0000-000000000001', 'panaderia/web', 9, 'x', 'x', '{x}', true, now()) $$,
  '42501', null, 'nor writes a pull request');
select throws_ok($$ update public.code_pulls set open = false $$, '42501', null, '... changes none');
select throws_ok($$ delete from public.code_pulls $$, '42501', null, '... and deletes none');
select throws_ok(
  $$ insert into public.code_roads (org_id, repo, road, sha, seq, run_id, run_at) values ('10000000-0000-0000-0000-000000000001', 'panaderia/web', 'app', 'x', 1, 1, now()) $$,
  '42501', null, 'nor writes a road''s run');
select throws_ok($$ update public.code_roads set seq = 9 $$, '42501', null, '... changes none');
select throws_ok($$ delete from public.code_roads $$, '42501', null, '... and deletes none');

-- Another organisation's owner reads none of it.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select is(
  (select row(
    (select count(*) from public.code_commits where org_id = '10000000-0000-0000-0000-000000000001'),
    (select count(*) from public.code_pulls where org_id = '10000000-0000-0000-0000-000000000001'),
    (select count(*) from public.code_roads where org_id = '10000000-0000-0000-0000-000000000001'))::text),
  '(0,0,0)',
  'another organisation''s owner reads none of the three');

set local role anon;
select throws_ok($$ select * from public.code_commits $$, '42501', null, 'nobody signed out reads commits');
select throws_ok($$ select * from public.code_pulls $$, '42501', null, '... pull requests');
select throws_ok($$ select * from public.code_roads $$, '42501', null, '... or road runs');
reset role;

-- A source takes its evidence with it.
delete from public.plan_sources where org_id = '10000000-0000-0000-0000-000000000001' and repo = 'panaderia/web';
select is(
  (select row(
    (select count(*) from public.code_commits where org_id = '10000000-0000-0000-0000-000000000001' and repo = 'panaderia/web'),
    (select count(*) from public.code_pulls where org_id = '10000000-0000-0000-0000-000000000001'),
    (select count(*) from public.code_roads where org_id = '10000000-0000-0000-0000-000000000001'))::text),
  '(0,0,0)',
  'deleting a source deletes its evidence');
select is(
  (select row(
    (select count(*) from public.code_commits where org_id = '10000000-0000-0000-0000-000000000002' and repo = 'panaderia/web'),
    (select count(*) from public.code_pulls where org_id = '10000000-0000-0000-0000-000000000002' and repo = 'panaderia/web'),
    (select count(*) from public.code_roads where org_id = '10000000-0000-0000-0000-000000000002' and repo = 'panaderia/web'))::text),
  '(2,1,1)',
  '... and none of another organisation''s source of the same repo');

select * from finish();
rollback;
