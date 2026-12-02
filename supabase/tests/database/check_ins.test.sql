-- Dirección's questions (20261202100000_check_ins.sql): a routine of the main agent's with a
-- catalogue key, only in a personal space, once per key and person, outside the ten-routine cap.
begin;
select plan(9);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'berto@example.com');

insert into public.organizations (id, slug, name, kind, created_by) values
  ('10000000-0000-0000-0000-000000000001', 'personal-ana', 'Personal', 'personal', '00000000-0000-0000-0000-00000000000a'),
  ('10000000-0000-0000-0000-000000000002', 'panaderia', 'Panadería', 'company', '00000000-0000-0000-0000-00000000000b');

insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000b', 'owner', 'Berto');

insert into public.agents (id, org_id, name, ghost, department, member_default, runner, is_main) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Dirección', 'secretaria', 'direccion', 'talk', 'chat', true),
  ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'Finanzas', 'finanzas', 'finanzas', 'talk', 'chat', false),
  ('20000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000002', 'Dirección', 'secretaria', 'direccion', 'talk', 'chat', true);

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';

select is(
  (select check_in from public.create_routine('20000000-0000-0000-0000-000000000001', '¿Cómo has dormido?', 'Pregúntame cómo he dormido.',
    'days', '{1,2,3,4,5,6,7}', null, 9::smallint, 0::smallint, 'sueno')),
  'sueno', 'a person turns on one of Dirección''s questions in her personal space');
select throws_ok(
  $$ select public.create_routine('20000000-0000-0000-0000-000000000001', '¿Cómo has dormido?', 'Otra vez', 'days', null, null, 22::smallint, 0::smallint, 'sueno') $$,
  '23505', null, 'each question once per person');
select throws_ok(
  $$ select public.create_routine('20000000-0000-0000-0000-000000000001', 'Algo', 'Algo', 'days', null, null, 9::smallint, 0::smallint, 'horoscopo') $$,
  '23514', null, 'only the catalogue''s questions');
select throws_ok(
  $$ select public.create_routine('20000000-0000-0000-0000-000000000002', '¿Algún gasto?', 'Pregúntame', 'days', null, null, 21::smallint, 0::smallint, 'gastos') $$,
  '22023', null, 'questions are the main agent''s, not another agent''s');
select lives_ok(
  $$ select public.create_routine('20000000-0000-0000-0000-000000000002', 'Resumen', 'Resumen de gastos', 'days', null, null, 9::smallint, 0::smallint) $$,
  'a routine without a question is made as before');

-- Ten ordinary routines; the question she already has doesn't count, and another still fits.
select lives_ok(
  $$ select public.create_routine('20000000-0000-0000-0000-000000000002', 'R' || n, 'Haz ' || n, 'days', null, null, 9::smallint, 0::smallint)
     from generate_series(2, 10) n $$,
  'up to ten ordinary routines');
select throws_ok(
  $$ select public.create_routine('20000000-0000-0000-0000-000000000002', 'Once', 'Once', 'days', null, null, 9::smallint, 0::smallint) $$,
  '54000', null, '... and not one more');
select is(
  (select check_in from public.create_routine('20000000-0000-0000-0000-000000000001', '¿Qué has hecho hoy?', 'Pregúntame qué he hecho hoy.',
    'days', '{1,2,3,4,5}', null, 21::smallint, 0::smallint, 'dia')),
  'dia', 'questions don''t count towards the ten');

-- Berto's company: Dirección's chat is the whole team's, so no questions there.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select throws_ok(
  $$ select public.create_routine('20000000-0000-0000-0000-000000000003', '¿Qué te preocupa?', 'Pregúntame', 'days', '{7}', null, 20::smallint, 0::smallint, 'preocupa') $$,
  '22023', null, 'no questions in a company space');

select * from finish();
rollback;
