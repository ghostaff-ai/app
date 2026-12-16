-- Which answers become a review of what an agent could learn (20261217300000_lesson_reviews.sql): the engine's queue,
-- that nobody in the app reads or moves, their own organisation's member or another's.
begin;
select plan(17);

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
insert into public.agents (id, org_id, name, slug, ghost, department, member_default) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Ventas', 'ventas', 'base', 'marketing', 'talk');
insert into public.answers (id, org_id, agent_id, source, tray, item, action, note, answered_by, answered_by_name, answered_at) values
  ('50000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001',
   'tray', 'informes', 'uno', 'ok', 'En tres líneas', '00000000-0000-0000-0000-00000000000a', 'Ana', now() - interval '1 hour');

set local role service_role;
select results_eq($$ select agent_id from public.queue_lesson_reviews(array['panaderia']) $$,
  $$ values ('30000000-0000-0000-0000-000000000001'::uuid) $$, 'the engine queues an answer with words');

-- The owner of the organisation, a member of it and someone of another: the same for the three.
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select throws_ok($$ select * from public.lesson_reviews $$, '42501', null, 'an owner does not read the queue');
select throws_ok($$ select * from public.queue_lesson_reviews() $$, '42501', null, '... nor fills it');
select throws_ok($$ select * from public.claim_lesson_reviews('30000000-0000-0000-0000-000000000001') $$, '42501', null, '... nor takes from it');
select throws_ok($$ select public.finish_lesson_review(gen_random_uuid(), 'kept') $$, '42501', null, '... nor closes a review');
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select throws_ok($$ select * from public.lesson_reviews $$, '42501', null, 'a member does not read the queue');
select throws_ok($$ select * from public.claim_lesson_reviews('30000000-0000-0000-0000-000000000001') $$, '42501', null, '... nor takes from it');
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select throws_ok($$ select * from public.lesson_reviews $$, '42501', null, 'another organisation''s owner does not read the queue');
select throws_ok($$ delete from public.lesson_reviews $$, '42501', null, '... nor empties it');
select throws_ok($$ select * from public.queue_lesson_reviews(array['panaderia']) $$, '42501', null, '... nor fills it');
select throws_ok($$ select * from public.claim_lesson_reviews('30000000-0000-0000-0000-000000000001') $$, '42501', null, '... nor takes from it');
select throws_ok($$ select public.finish_lesson_review(gen_random_uuid(), 'kept') $$, '42501', null, '... nor closes a review');
reset role;
select ok((select relrowsecurity from pg_class where oid = 'public.lesson_reviews'::regclass), 'row-level security is on');

set local role service_role;
select results_eq($$ select person_name, words, said from public.claim_lesson_reviews('30000000-0000-0000-0000-000000000001') $$,
  $$ values ('Ana', 'En tres líneas', null::text) $$, 'the engine takes the person''s words');
select throws_ok($$ select public.finish_lesson_review((select review_id from public.lesson_reviews), 'maybe') $$, '22023', null, 'a review ends one of the known ways');
select is(public.finish_lesson_review((select review_id from public.lesson_reviews), 'kept', repeat('a', 40)), true, 'the engine closes it');
select is(public.finish_lesson_review((select review_id from public.lesson_reviews), 'nothing'), false, '... once');

select * from finish();
rollback;
