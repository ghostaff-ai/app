-- What a space has grown (20261230100000_space_growth.sql): counted from what is there, as whoever asks, so a member
-- counts no agent they can't see and another space's owner counts nothing.
begin;
select plan(11);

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
insert into public.agents (id, org_id, name, ghost, department, member_default, is_main) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Dirección', 'secretaria', 'direccion', 'talk', true),
  ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'Redes', 'redes', 'marketing', 'talk', false),
  ('20000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', 'Nóminas', 'finanzas', 'finanzas', 'none', false);
-- What making an agent may have set up by itself is not what is counted here.
delete from public.agent_routines where org_id = '10000000-0000-0000-0000-000000000001';
insert into public.agent_routines (org_id, agent_id, created_by, title, instruction, kind, hour, paused) values
  ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000a', 'Semana', 'Resume', 'days', 9, false),
  ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000a', 'Parada', 'Resume', 'days', 9, true),
  ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-00000000000a', 'Cierre', 'Cierra', 'days', 9, false);
insert into public.agent_autonomy (org_id, agent_id, kind, level) values
  ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', 'decision:gasto', 'alone'),
  ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', 'decision:precio', 'asks'),
  ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000003', 'decision:pago', 'veto');
insert into public.ways_in (org_id, way, answer) values
  ('10000000-0000-0000-0000-000000000001', 'compartir', 'done'),
  ('10000000-0000-0000-0000-000000000001', 'correo', 'yes');
insert into public.record_files (org_id, path, content, sha, size) values
  ('10000000-0000-0000-0000-000000000001', 'memoria/empresa/horario.md', 'Abre a las 7', 'a', 12),
  ('10000000-0000-0000-0000-000000000001', 'memoria/empresa/gente/ana.md', 'Es la dueña', 'b', 11),
  ('10000000-0000-0000-0000-000000000001', 'memoria/empresa/logo.png', null, 'c', 900),
  ('10000000-0000-0000-0000-000000000001', 'contabilidad/2026.md', 'Cuentas', 'd', 7);

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select results_eq(
  $$ select notes, accounts, ways, agents, routines, rules from public.space_growth('10000000-0000-0000-0000-000000000001') $$,
  $$ values (2, 0, 1, 2, 2, 2) $$,
  'an owner counts it all: notes of the memory only, no paused task, no kind of decision that still asks');
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select results_eq(
  $$ select notes, ways, agents, routines, rules from public.space_growth('10000000-0000-0000-0000-000000000001') $$,
  $$ values (2, 1, 1, 1, 1) $$,
  'a member counts nothing of an agent they can''t see');
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select results_eq(
  $$ select notes, accounts, ways, agents, routines, rules from public.space_growth('10000000-0000-0000-0000-000000000001') $$,
  $$ values (0, 0, 0, 0, 0, 0) $$,
  'another space''s owner counts nothing');
select is((select agents from public.space_growth('10000000-0000-0000-0000-000000000002')), 0, 'Dirección itself is no agent under it');
set local role anon;
select throws_ok($$ select * from public.space_growth('10000000-0000-0000-0000-000000000001') $$, '42501', null, 'nobody signed out asks');

-- Hidden, by each person for themselves.
reset role;
insert into public.profiles (user_id, full_name) values
  ('00000000-0000-0000-0000-00000000000a', 'Ana'), ('00000000-0000-0000-0000-00000000000b', 'Bea')
on conflict (user_id) do nothing;
delete from public.profiles where user_id = '00000000-0000-0000-0000-00000000000c';
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select ok((select shown from public.space_growth('10000000-0000-0000-0000-000000000001')), 'shown until someone hides it');
select lives_ok($$ select public.show_growth(false) $$, 'a person hides it');
select ok(not (select shown from public.space_growth('10000000-0000-0000-0000-000000000001')), 'and it is hidden for them');
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select ok((select shown from public.space_growth('10000000-0000-0000-0000-000000000001')), 'nobody else''s changes');
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select throws_ok($$ select public.show_growth(false) $$, 'P0002', null, 'someone with no profile yet is told so');
set local role anon;
select throws_ok($$ select public.show_growth(false) $$, '42501', null, 'nobody signed out changes it');

select * from finish();
rollback;
