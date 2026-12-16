-- Only an organisation's owners choose which Google Cloud account an agent's runs get, through set_agent_google,
-- and an agent's own account is the engine's alone (invariant 1).
begin;
select plan(17);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'bea@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'carla@example.com');

insert into public.organizations (id, slug, name) values
  ('10000000-0000-0000-0000-000000000001', 'panaderia', 'Panadería'),
  ('10000000-0000-0000-0000-000000000002', 'taller', 'Taller');

insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'member', 'Bea'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000c', 'owner', 'Carla');

insert into public.agents (id, org_id, name, ghost, department, runner, task, model, tools, max_turns) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Finanzas', 'finanzas', 'finanzas', 'ghostaff',
   'Lleva las cuentas', 'claude-sonnet-4-6', '{Read}', 20),
  ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'Comercial', 'base', 'marketing', 'chat', null, null, null, null);

insert into public.agent_cloud_accounts (agent_id, org_id, email, unique_id) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001',
   'agt-200000000000000000000000@ghostaff-tenants-beta.iam.gserviceaccount.com', '111111111111111111111');

select is((select google_access from public.agents where id = '20000000-0000-0000-0000-000000000001'), 'off', 'a new agent has no Google Cloud');
select throws_ok(
  $$ insert into public.agent_cloud_accounts (agent_id, org_id, email, unique_id) values
     ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001',
      'org-100000000000000000000000@ghostaff-tenants-beta.iam.gserviceaccount.com', '222222222222222222222') $$,
  '23514', null, 'an agent''s own account is never its organisation''s');

set local role authenticated;

-- Ana, owner of the bakery.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select lives_ok($$ select public.set_agent_google('20000000-0000-0000-0000-000000000001', 'shared') $$, 'an owner gives it the organisation''s');
select is((select google_access from public.agents where id = '20000000-0000-0000-0000-000000000001'), 'shared', '... and the agent has it');
select lives_ok($$ select public.set_agent_google('20000000-0000-0000-0000-000000000001', 'own') $$, '... or one of its own');
select is((select google_access from public.agents where id = '20000000-0000-0000-0000-000000000001'), 'own', '... and the agent has that one');
select throws_ok($$ select public.set_agent_google('20000000-0000-0000-0000-000000000001', 'all') $$, '22023', null, 'nothing else');
select throws_ok($$ select public.set_agent_google('20000000-0000-0000-0000-000000000001', null) $$, '22023', null, '... nor nothing');
select throws_ok($$ select public.set_agent_google('20000000-0000-0000-0000-000000000002', 'shared') $$, '22023', null, 'an agent that only answers in chat gets none');
select lives_ok($$ select public.set_agent_google('20000000-0000-0000-0000-000000000002', 'off') $$, '... and taking it away always works');
select throws_ok($$ select * from public.agent_cloud_accounts $$, '42501', null, 'an owner does not read the accounts from the app');
select throws_ok($$ update public.agents set google_access = 'shared' $$, '42501', null, 'nobody writes the table directly');

-- Bea, a member.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select throws_ok($$ select public.set_agent_google('20000000-0000-0000-0000-000000000001', 'off') $$, '42501', null, 'a member does not choose it');

-- Carla, owner of the workshop.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select throws_ok($$ select public.set_agent_google('20000000-0000-0000-0000-000000000001', 'off') $$, '42501', null, 'nor does another organisation''s owner');
select throws_ok(
  $$ insert into public.agent_cloud_accounts (agent_id, org_id, email, unique_id) values
     ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002', 'agt-300000000000000000000000@ghostaff-tenants-beta.iam.gserviceaccount.com', '333333333333333333333') $$,
  '42501', null, '... nor claim an account');

reset role;
select is((select google_access from public.agents where id = '20000000-0000-0000-0000-000000000001'), 'own', 'nothing of theirs changed it');
delete from public.agents where id = '20000000-0000-0000-0000-000000000001';
select is((select count(*) from public.agent_cloud_accounts), 0::bigint, 'the row goes with the agent');

select * from finish();
rollback;
