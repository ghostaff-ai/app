-- Legacy jobs without an agent row (20261213300000_stray_jobs.sql): noted under the organisation whose
-- agents share their Google Cloud project, never readable by anyone but the engine.
begin;
select plan(12);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'ola@example.com');
insert into public.organizations (id, slug, name) values
  ('10000000-0000-0000-0000-000000000001', 'sj-ordago', 'Órdago'),
  ('10000000-0000-0000-0000-000000000002', 'sj-taller', 'Taller');
insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000c', 'owner', 'Ola');
insert into public.agents (id, org_id, name, ghost, department, is_main, runner, job_project, job_region, job_name, job_identity) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Correo', 'base', 'direccion', false, 'ordago_job', 'sj-agentes', 'europe-west1', 'correo', 'ordago-correo@sj-agentes.iam.gserviceaccount.com');

set local role service_role;
select is(public.note_stray_job('ORDAGO-releaser@sj-agentes.iam.gserviceaccount.com', 'releaser'), '10000000-0000-0000-0000-000000000001'::uuid,
  'a job of the same project without a row is noted under that organisation');
select is(public.note_stray_job('ordago-releaser@sj-agentes.iam.gserviceaccount.com', 'releaser'), '10000000-0000-0000-0000-000000000001'::uuid, 'again');
select is((select slug || ' ' || times from public.stray_jobs where identity = 'ordago-releaser@sj-agentes.iam.gserviceaccount.com'), 'releaser 2',
  'once, counted');
select is(public.note_stray_job('ordago-correo@sj-agentes.iam.gserviceaccount.com', 'correo'), null, 'one with its row is not stray');
select is(public.note_stray_job('x@otro-proyecto.iam.gserviceaccount.com', 'x'), null, 'one of a project no organisation uses is noted nowhere');
select throws_ok($$ select public.note_stray_job('nadie', null) $$, '22023', null, 'a caller must be an account');

-- Another organisation with agents in the same project: whose the stray is can't be told, so it is noted nowhere.
reset role;
insert into public.agents (id, org_id, name, ghost, department, is_main, runner, job_project, job_region, job_name, job_identity) values
  ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002', 'Caja', 'base', 'finanzas', false, 'ordago_job', 'sj-agentes', 'europe-west1', 'caja', 'taller-caja@sj-agentes.iam.gserviceaccount.com');
set local role service_role;
select is(public.note_stray_job('z@sj-agentes.iam.gserviceaccount.com', 'z'), null, 'a project two organisations use: noted nowhere');
select is((select count(*)::int from public.stray_jobs where identity = 'z@sj-agentes.iam.gserviceaccount.com'), 0, '... no row');

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select throws_ok($$ select count(*) from public.stray_jobs $$, '42501', null, 'not even its organisation''s owner reads them');
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select throws_ok($$ select count(*) from public.stray_jobs $$, '42501', null, 'nor another organisation''s');
select throws_ok($$ select public.note_stray_job('y@sj-agentes.iam.gserviceaccount.com', 'y') $$, '42501', null, 'and nobody but the engine notes one');

set local role anon;
select throws_ok($$ select count(*) from public.stray_jobs $$, '42501', null, 'nor anyone signed out');

select * from finish();
rollback;
