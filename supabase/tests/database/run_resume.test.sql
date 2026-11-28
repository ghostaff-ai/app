-- A run paused at its subscription's limit (20261129200000_run_resume.sql): only a running run waits, it
-- still holds the agent's one run at a time, members see until when it waits, never where its state is.
begin;
select plan(7);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'bea@example.com');
insert into public.organizations (id, slug, name) values
  ('10000000-0000-0000-0000-000000000001', 'pausa', 'Pausa'),
  ('10000000-0000-0000-0000-000000000002', 'otra', 'Otra');
insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000b', 'owner', 'Bea');
insert into public.agents (id, org_id, name, ghost, department, member_default, slug, runner, task, model, tools, max_turns) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'La Mesa', 'base', 'marketing', 'read',
   'la-mesa', 'ghostaff', 'Hace el episodio.', 'claude-opus-5-5', array['Read', 'Bash'], 200);

insert into public.agent_runs (id, org_id, agent_id, origin, nonce_hash, resume_at, resumes, resume_path) values
  ('40000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001',
   'person', repeat('ab', 32), now() + interval '2 hours', 1,
   '10000000-0000-0000-0000-000000000001/20000000-0000-0000-0000-000000000001/40000000-0000-0000-0000-000000000001.resume-1.tar.gz');

select throws_ok(
  $$ insert into public.agent_runs (org_id, agent_id, origin, nonce_hash) values
     ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'person', repeat('cd', 32)) $$,
  '23505', null, 'a paused run still holds its agent''s one run at a time');
select throws_ok(
  $$ update public.agent_runs set state = 'done' where id = '40000000-0000-0000-0000-000000000001' $$,
  '23514', null, 'only a running run waits to resume');
select throws_ok(
  $$ update public.agent_runs set resume_path = '../otra/cosa.tar.gz' where id = '40000000-0000-0000-0000-000000000001' $$,
  '23514', null, 'its state is only ever at its own place in the bucket');
select throws_ok(
  $$ update public.agent_runs set resumes = 51 where id = '40000000-0000-0000-0000-000000000001' $$,
  '23514', null, 'a run is paused a bounded number of times');

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select is((select resumes from public.agent_runs where id = '40000000-0000-0000-0000-000000000001'), 1, 'an owner sees that the run was paused');
select throws_ok($$ select resume_path from public.agent_runs $$, '42501', null, 'where its state is kept stays with the engine');

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select is((select count(*) from public.agent_runs where id = '40000000-0000-0000-0000-000000000001')::int, 0, 'another organisation''s member sees nothing of it');

select * from finish();
rollback;
