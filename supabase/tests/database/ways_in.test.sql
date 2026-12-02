-- Ways in (20261202200000_ways_in.sql): the engine proposes, a member of the space answers from the
-- card, and a no (or a way done) stays for good. Nobody writes the table from the app, and nobody
-- reads another space's.
begin;
select plan(11);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'carla@example.com');

insert into public.organizations (id, slug, name) values
  ('10000000-0000-0000-0000-000000000001', 'panaderia', 'Panadería'),
  ('10000000-0000-0000-0000-000000000002', 'taller', 'Taller');

insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000c', 'owner', 'Carla');

-- What the engine writes, as the service role.
select lives_ok(
  $$ insert into public.ways_in (org_id, way, offered_to) values
     ('10000000-0000-0000-0000-000000000001', 'correo', '00000000-0000-0000-0000-00000000000a'),
     ('10000000-0000-0000-0000-000000000001', 'compartir', '00000000-0000-0000-0000-00000000000a') $$,
  'the engine proposes a way');
select throws_ok(
  $$ insert into public.ways_in (org_id, way) values ('10000000-0000-0000-0000-000000000001', 'correo') $$,
  '23505', null, 'one row per space and way');
select throws_ok(
  $$ insert into public.ways_in (org_id, way) values ('10000000-0000-0000-0000-000000000001', 'telepatia') $$,
  '23514', null, 'only the catalogue''s ways');

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';

select is((select count(*) from public.ways_in), 2::bigint, 'a member reads her space''s proposals');
select is((select answer from public.answer_way_in('10000000-0000-0000-0000-000000000001', 'correo', 'no')), 'no', 'and says no from the card');
select is((select answer from public.answer_way_in('10000000-0000-0000-0000-000000000001', 'correo', 'yes')), 'no', '... which stays no');
select is((select answer from public.answer_way_in('10000000-0000-0000-0000-000000000001', 'compartir', 'done')), 'done', 'a way followed by its steps is done');
select throws_ok(
  $$ select public.answer_way_in('10000000-0000-0000-0000-000000000001', 'whatsapp', 'yes') $$,
  'P0002', null, 'nothing to answer when nothing was proposed');
select throws_ok(
  $$ update public.ways_in set answer = null $$,
  '42501', null, 'the app never writes the table');

-- Carla, of another space.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select is((select count(*) from public.ways_in), 0::bigint, 'another space''s owner reads none');
select throws_ok(
  $$ select public.answer_way_in('10000000-0000-0000-0000-000000000001', 'compartir', 'no') $$,
  '42501', null, '... and answers none');

select * from finish();
rollback;
