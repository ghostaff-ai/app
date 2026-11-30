-- How an organisation's AI accounts are picked (20261130100000_ai_pick.sql):
-- the owner's order by default; changed only by its owner, never by a member or
-- another organisation's owner; read only by its own members.
begin;
select plan(10);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000e1', 'ana@example.com'),
  ('00000000-0000-0000-0000-0000000000e2', 'bea@example.com'),
  ('00000000-0000-0000-0000-0000000000e3', 'carla@example.com');
insert into public.organizations (id, slug, name) values
  ('30000000-0000-0000-0000-000000000001', 'panaderia-pick', 'Panadería'),
  ('30000000-0000-0000-0000-000000000002', 'taller-pick', 'Taller');
insert into public.memberships (org_id, user_id, role, display_name) values
  ('30000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000e1', 'owner', 'Ana'),
  ('30000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000e2', 'member', 'Bea'),
  ('30000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000e3', 'owner', 'Carla');

select is((select ai_pick from public.organizations where id = '30000000-0000-0000-0000-000000000001'), 'order', 'a new organisation uses its accounts in the owner''s order');

set local role authenticated;

-- Ana, the owner.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000e1", "role": "authenticated"}';
select lives_ok($$ select public.set_ai_pick('30000000-0000-0000-0000-000000000001', 'most_left') $$, 'the owner picks the subscription with the most use left');
select is((select ai_pick from public.organizations where id = '30000000-0000-0000-0000-000000000001'), 'most_left', '... and it is stored');
select throws_ok($$ select public.set_ai_pick('30000000-0000-0000-0000-000000000001', 'random') $$, '22023', null, '... never a way there is not');
update public.organizations set ai_pick = 'order' where id = '30000000-0000-0000-0000-000000000001';
select is((select ai_pick from public.organizations where id = '30000000-0000-0000-0000-000000000001'), 'most_left', '... and never by writing the table');

-- Bea, a member.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000e2", "role": "authenticated"}';
select is((select ai_pick from public.organizations where id = '30000000-0000-0000-0000-000000000001'), 'most_left', 'a member reads it');
select throws_ok($$ select public.set_ai_pick('30000000-0000-0000-0000-000000000001', 'order') $$, '42501', null, '... and does not change it');

-- Carla, another organisation's owner.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000e3", "role": "authenticated"}';
select is((select count(*)::int from public.organizations where id = '30000000-0000-0000-0000-000000000001'), 0, 'another organisation''s owner does not read it');
select throws_ok($$ select public.set_ai_pick('30000000-0000-0000-0000-000000000001', 'order') $$, '42501', null, '... nor change it');

reset role;
select is((select ai_pick from public.organizations where id = '30000000-0000-0000-0000-000000000001'), 'most_left', 'what the owner chose stands');

select * from finish();
rollback;
