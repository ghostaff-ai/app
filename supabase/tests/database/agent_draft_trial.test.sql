-- A draft's trial (20261209970000_agent_draft_trial.sql, agent-builder.md slice 3): the engine keeps
-- what the trial answered in the draft, as the owner who asked for it. A member and another
-- organisation's owner can't, and a draft no longer open takes no trial.
begin;
select plan(10);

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
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Dirección', 'secretaria', 'direccion', 'talk', true);

create temporary table ids (name text primary key, id uuid) on commit drop;
grant all on ids to authenticated, service_role;

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
insert into ids select 'draft', id from public.create_agent_draft('10000000-0000-0000-0000-000000000001', 'Quiero alguien que lea las facturas');

select lives_ok(
  $$ select public.set_agent_draft_trial((select id from ids where name = 'draft'), '  Hoy leería tres facturas.  ') $$,
  'an owner keeps the trial''s answer in the draft');
select is(
  (select trial->>'text' from public.agent_drafts where id = (select id from ids where name = 'draft')), 'Hoy leería tres facturas.',
  '... trimmed');
select ok(
  (select (trial->>'ran_at')::timestamptz is not null and status = 'open' from public.agent_drafts where id = (select id from ids where name = 'draft')),
  '... with when it ran, and the draft stays open');
select throws_ok(
  $$ select public.set_agent_draft_trial((select id from ids where name = 'draft'), '   ') $$,
  '22023', null, 'a trial needs an answer');
select throws_ok(
  $$ select public.set_agent_draft_trial((select id from ids where name = 'draft'), repeat('x', 20001)) $$,
  '22023', null, '... of at most 20000 characters');

-- Bea, a member, and Carla, another organisation's owner.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select throws_ok(
  $$ select public.set_agent_draft_trial((select id from ids where name = 'draft'), 'Nada') $$,
  'P0002', null, 'a member can''t write a trial');
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select throws_ok(
  $$ select public.set_agent_draft_trial((select id from ids where name = 'draft'), 'Nada') $$,
  'P0002', null, 'another organisation''s owner can''t either');

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select is(
  (select trial->>'text' from public.agent_drafts where id = (select id from ids where name = 'draft')), 'Hoy leería tres facturas.',
  'their attempts changed nothing');
select lives_ok($$ select public.abandon_agent_draft((select id from ids where name = 'draft')) $$, 'Ana discards it');
select throws_ok(
  $$ select public.set_agent_draft_trial((select id from ids where name = 'draft'), 'Tarde') $$,
  '22023', null, 'a discarded draft takes no trial');

select * from finish();
rollback;
