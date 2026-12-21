-- The agents' health tools (docs/plans/ongoing/wearables.md, Readers): the
-- engine offers them only in a personal space whose one member is the person
-- it belongs to, asked through health.agents_may_read, which only the engine
-- (service role) may call.
begin;
select plan(9);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'bea@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'carla@example.com');

insert into public.organizations (id, slug, name, kind, created_by) values
  ('10000000-0000-0000-0000-000000000001', 'personal-ana', 'Personal', 'personal', '00000000-0000-0000-0000-00000000000a'),
  ('10000000-0000-0000-0000-000000000002', 'panaderia', 'Panadería', 'company', '00000000-0000-0000-0000-00000000000b'),
  ('10000000-0000-0000-0000-000000000003', 'personal-bea', 'Personal', 'personal', '00000000-0000-0000-0000-00000000000b'),
  ('10000000-0000-0000-0000-000000000004', 'personal-carla', 'Personal', 'personal', '00000000-0000-0000-0000-00000000000c');

insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000b', 'owner', 'Bea'),
  ('10000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-00000000000b', 'owner', 'Bea'),
  -- Carla is not in the space she made; Bea is.
  ('10000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-00000000000b', 'owner', 'Bea');

-- As the engine.
select ok(health.agents_may_read('10000000-0000-0000-0000-000000000001'),
  'a personal space with only its own person: its agents read its health');
select ok(not health.agents_may_read('10000000-0000-0000-0000-000000000002'),
  'a company: never');
select ok(not health.agents_may_read('10000000-0000-0000-0000-000000000004'),
  'a personal space its own person is not in: never');
select ok(not health.agents_may_read('10000000-0000-0000-0000-0000000000ff'),
  'a space that is not there: never');

insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-00000000000a', 'member', 'Ana');
select ok(not health.agents_may_read('10000000-0000-0000-0000-000000000003'),
  'a personal space someone else was invited into: never, the guest would read what the agents say');
delete from public.memberships
  where org_id = '10000000-0000-0000-0000-000000000003' and user_id = '00000000-0000-0000-0000-00000000000a';
select ok(health.agents_may_read('10000000-0000-0000-0000-000000000003'),
  '... and again once the guest is gone');

-- Nobody but the engine asks.
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select throws_ok($$ select health.agents_may_read('10000000-0000-0000-0000-000000000001') $$,
  '42501', null, 'a member cannot call it');
reset role;
set local role anon;
select throws_ok($$ select health.agents_may_read('10000000-0000-0000-0000-000000000001') $$,
  '42501', null, 'nor anyone signed out');
reset role;
set local role service_role;
select ok(health.agents_may_read('10000000-0000-0000-0000-000000000001'), 'the engine can');

select * from finish();
rollback;
