-- The repos an agent may use besides its record (20261126700000_agent_repos.sql):
-- a short list of {repo, write, main?}, each repo once, and no one but the service role sets it
-- (main: 20261127210000_agent_repos_main.sql; prs: 20261128970000_agent_repos_prs.sql;
-- ci and workflows: 20261217400000_agent_repos_ci.sql; prs to read only: 20261217880000_agent_repos_read_prs.sql).
begin;
select plan(35);

insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000000a', 'ana@example.com');
insert into public.organizations (id, slug, name) values ('10000000-0000-0000-0000-000000000001', 'panaderia', 'Panadería');
insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana');
insert into public.agents (id, org_id, name, ghost, department, member_default, slug) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'SEO', 'base', 'marketing', 'read', 'seo');

select is((select repos from public.agents where id = '20000000-0000-0000-0000-000000000001'), '[]'::jsonb, 'an agent has no repos besides its record by default');

select lives_ok(
  $$ update public.agents set repos = '[{"repo": "panaderia/web", "write": false}, {"repo": "panaderia/app", "write": true}]'
     where id = '20000000-0000-0000-0000-000000000001' $$,
  'the service role sets which repos and which it may write');

select throws_ok(
  $$ update public.agents set repos = '[{"repo": "panaderia/web"}]' where id = '20000000-0000-0000-0000-000000000001' $$,
  '23514', null, 'each repo says whether it may be written');

select throws_ok(
  $$ update public.agents set repos = '[{"repo": "panaderia/web --upload-pack=x", "write": false}]' where id = '20000000-0000-0000-0000-000000000001' $$,
  '23514', null, 'a repo is owner/name and nothing else');

select throws_ok(
  $$ update public.agents set repos = '[{"repo": "panaderia/web", "write": false, "token": "x"}]' where id = '20000000-0000-0000-0000-000000000001' $$,
  '23514', null, 'nothing else rides along in the list');

select throws_ok(
  $$ update public.agents set repos = '[{"repo": "panaderia/web", "write": false}, {"repo": "Panaderia/Web", "write": true}]'
     where id = '20000000-0000-0000-0000-000000000001' $$,
  '23514', null, 'each repo once');

select throws_ok(
  $$ update public.agents set repos = '{"repo": "panaderia/web", "write": false}' where id = '20000000-0000-0000-0000-000000000001' $$,
  '23514', null, 'a list, not one repo');

select lives_ok(
  $$ update public.agents set repos = '[{"repo": "panaderia/reels", "write": true, "main": true}, {"repo": "panaderia/web", "write": true, "main": false}]'
     where id = '20000000-0000-0000-0000-000000000001' $$,
  'a repo it writes may also take pushes to main');

select throws_ok(
  $$ update public.agents set repos = '[{"repo": "panaderia/reels", "write": false, "main": true}]' where id = '20000000-0000-0000-0000-000000000001' $$,
  '23514', null, 'main only on a repo it writes');

select throws_ok(
  $$ update public.agents set repos = '[{"repo": "panaderia/reels", "write": true, "main": "yes"}]' where id = '20000000-0000-0000-0000-000000000001' $$,
  '23514', null, 'main is yes or no');

select lives_ok(
  $$ update public.agents set repos = '[{"repo": "panaderia/app", "write": true, "prs": true}, {"repo": "panaderia/web", "write": false, "prs": false}]'
     where id = '20000000-0000-0000-0000-000000000001' $$,
  'a repo it writes may also take its pull requests, through gh');

select lives_ok(
  $$ update public.agents set repos = '[{"repo": "panaderia/app", "write": false, "prs": true}]' where id = '20000000-0000-0000-0000-000000000001' $$,
  'a repo it only reads may give it its pull requests, to read');

select throws_ok(
  format('update public.agents set accounts = ''{}'', tools = ''{Bash}'', repos = ''[{"repo": "panaderia/app", "write": false, "prs": true, %s}]'' where id = ''20000000-0000-0000-0000-000000000001''', extra),
  '23514', null, 'but never starts its CI nor changes it: ' || extra)
from (values ('"ci": {}'), ('"workflows": true')) as t (extra);

select throws_ok(
  $$ update public.agents set repos = '[{"repo": "panaderia/app", "write": true, "prs": "yes"}]' where id = '20000000-0000-0000-0000-000000000001' $$,
  '23514', null, 'prs is yes or no');

select lives_ok(
  $$ update public.agents set tools = '{Bash,Read}', accounts = '{}', repos = '[{"repo": "panaderia/app", "write": true, "prs": true, "workflows": true,
       "ci": {"start": {"e2e.yml": {}, "backfill.yml": {"env": "beta"}}, "rerun": {"tests.yml": "develop"}, "rerun_prs": ["e2e.yml"]}}]'
     where id = '20000000-0000-0000-0000-000000000001' $$,
  'a repo whose pull requests it handles may let it start some workflows and change them');

-- Whoever changes a workflow decides what CI runs: whoever writes the web could tell it what to run.
select throws_ok(
  format('update public.agents set %s where id = ''20000000-0000-0000-0000-000000000001''', change),
  '23514', null, 'an agent that changes workflows reads no web and no account unnamed: ' || change)
from (values ('tools = ''{Bash,WebFetch}'''), ('tools = ''{"WebSearch(x)"}'''), ('tools = null'), ('browser = true'), ('accounts = null')) as t (change);

select throws_ok(
  $$ update public.agents set tools = '{WebFetch}', repos = '[{"repo": "panaderia/app", "write": true, "prs": true, "workflows": true}]'
     where id = '20000000-0000-0000-0000-000000000001' $$,
  '23514', null, 'nor one that only changes them: its push starts them');

select lives_ok(
  $$ update public.agents set tools = '{Bash,WebFetch}', browser = true, repos = '[{"repo": "panaderia/app", "write": true, "prs": true, "ci": {}}]'
     where id = '20000000-0000-0000-0000-000000000001' $$,
  'one that only starts them may read the web');

select throws_ok(
  format('update public.agents set repos = %L where id = ''20000000-0000-0000-0000-000000000001''', jsonb_build_array('{"repo": "panaderia/app", "write": true, "prs": true}'::jsonb || extra)),
  '23514', null, why)
from (values
  ('{"prs": false, "ci": {}}'::jsonb, 'starting CI only where it handles the pull requests'),
  ('{"prs": false, "workflows": true}', 'changing workflows only where it handles the pull requests'),
  ('{"workflows": "yes"}', 'workflows is yes or no'),
  ('{"ci": true}', 'ci is what it may start'),
  ('{"ci": {"all": {}}}', 'ci says only start and rerun'),
  ('{"ci": {"start": ["e2e.yml"]}}', 'each workflow with its fixed inputs'),
  ('{"ci": {"start": {"e2e.yml": {"env": 1}}}}', 'a fixed input is a text'),
  ('{"ci": {"start": {"../e2e.yml": {}}}}', 'a workflow is a file name'),
  ('{"ci": {"rerun_prs": {"e2e.yml": true}}}', 'the runs of a pull request are a list'),
  ('{"ci": {"rerun_prs": [1]}}', 'of file names'),
  ('{"ci": {"rerun": {"deploy.yml": "main"}}}', 'a run of production is never started again')
) as t (extra, why);

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select throws_ok(
  $$ update public.agents set repos = '[]' where id = '20000000-0000-0000-0000-000000000001' $$,
  '42501', null, 'an owner cannot change it from the app');

select * from finish();
rollback;
