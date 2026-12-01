-- Dirección's interview of a space (docs/plans/ongoing/direccion-goes-after-you.md): one row per
-- space. A member reads their space's, never another's, and nobody writes it from the app: the
-- engine does, with the service role, and marks topics in one statement.
begin;
select plan(12);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'berto@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'carla@example.com');

insert into public.organizations (id, slug, name) values
  ('10000000-0000-0000-0000-000000000001', 'panaderia', 'Panadería'),
  ('10000000-0000-0000-0000-000000000002', 'taller', 'Taller');

insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'member', 'Berto'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000c', 'owner', 'Carla');

-- What the engine writes, as the service role.
select lives_ok(
  $$ insert into public.space_interviews (org_id, status, started_by)
     values ('10000000-0000-0000-0000-000000000001', 'open', '00000000-0000-0000-0000-00000000000a') $$,
  'the engine starts a space''s interview');
insert into public.space_interviews (org_id, status) values ('10000000-0000-0000-0000-000000000002', 'offered');

select throws_ok(
  $$ insert into public.space_interviews (org_id, status) values ('10000000-0000-0000-0000-000000000001', 'open') $$,
  '23505', null, 'one interview per space');
select throws_ok(
  $$ update public.space_interviews set status = 'paused' where org_id = '10000000-0000-0000-0000-000000000001' $$,
  '23514', null, 'the status is offered, open, done or declined');
select throws_ok(
  $$ update public.space_interviews set nudges = 4 where org_id = '10000000-0000-0000-0000-000000000001' $$,
  '23514', null, 'three nudges at most');

select is(
  (select covered from public.interview_cover('10000000-0000-0000-0000-000000000001', array['oficio', 'vida'])),
  array['oficio', 'vida'], 'interview_cover marks topics');
select is(
  (select covered from public.interview_cover('10000000-0000-0000-0000-000000000001', array['vida', 'herramientas'])),
  array['herramientas', 'oficio', 'vida'], '... adding to what was there, once each');
select is(
  (select count(*) from public.interview_cover('10000000-0000-0000-0000-000000000003', array['oficio'])),
  0::bigint, '... and returns nothing for a space with no interview');

set local role authenticated;

-- Berto, a member of the bakery.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select is((select status from public.space_interviews), 'open', 'a member reads his space''s interview, and only it');
select throws_ok(
  $$ update public.space_interviews set status = 'done' $$,
  '42501', null, 'a member cannot change it from the app');
select throws_ok(
  $$ select public.interview_cover('10000000-0000-0000-0000-000000000001', array['objetivo']) $$,
  '42501', null, '... nor mark topics');

-- Carla, owner of the workshop.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select is((select status from public.space_interviews), 'offered', 'another space''s owner reads only her own');
select throws_ok(
  $$ insert into public.space_interviews (org_id, status) values ('10000000-0000-0000-0000-000000000001', 'declined') $$,
  '42501', null, 'nobody inserts one from the app');

select * from finish();
rollback;
