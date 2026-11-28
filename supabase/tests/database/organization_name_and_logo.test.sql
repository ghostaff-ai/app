-- A company's name and logo (20261129000000_organization_name_and_logo.sql):
-- changed only by its owner, never another organisation's; a personal space
-- keeps its own; the logo is seen by the company's members and nobody else.
begin;
select plan(14);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000f1', 'ana@example.com'),
  ('00000000-0000-0000-0000-0000000000f2', 'bea@example.com'),
  ('00000000-0000-0000-0000-0000000000f3', 'carla@example.com');
insert into public.organizations (id, slug, name, kind) values
  ('20000000-0000-0000-0000-000000000001', 'panaderia-ana', 'Panadería', 'company'),
  ('20000000-0000-0000-0000-000000000002', 'taller-carla', 'Taller', 'company'),
  ('20000000-0000-0000-0000-000000000003', 'personal-ana', 'Personal', 'personal');
insert into public.memberships (org_id, user_id, role, display_name) values
  ('20000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000f1', 'owner', 'Ana'),
  ('20000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000f2', 'member', 'Bea'),
  ('20000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000f3', 'owner', 'Carla'),
  ('20000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-0000000000f1', 'owner', 'Ana');
insert into storage.objects (bucket_id, name) values
  ('avatars', 'orgs/20000000-0000-0000-0000-000000000001/logo.jpg'),
  ('avatars', 'orgs/20000000-0000-0000-0000-000000000002/logo.jpg');

set local role authenticated;

-- Ana, the owner.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000f1", "role": "authenticated"}';
select lives_ok($$ select public.rename_organization('20000000-0000-0000-0000-000000000001', '  Panadería Ana  ') $$, 'the owner renames her company');
select is((select name from public.organizations where id = '20000000-0000-0000-0000-000000000001'), 'Panadería Ana', '... trimmed');
select throws_ok($$ select public.rename_organization('20000000-0000-0000-0000-000000000001', '   ') $$, '22023', null, '... never to nothing');
select throws_ok($$ select public.rename_organization('20000000-0000-0000-0000-000000000003', 'Mío') $$, '22023', null, 'a personal space keeps its name');
select is(public.set_organization_logo('20000000-0000-0000-0000-000000000001', 'orgs/20000000-0000-0000-0000-000000000001/logo.jpg'), null, 'the owner sets a logo, and there was none');
select is(public.set_organization_logo('20000000-0000-0000-0000-000000000001', null), 'orgs/20000000-0000-0000-0000-000000000001/logo.jpg', '... removing it hands back the one it had');
select throws_ok(
  $$ select public.set_organization_logo('20000000-0000-0000-0000-000000000001', 'orgs/20000000-0000-0000-0000-000000000002/logo.jpg') $$,
  '22023', null, '... and never takes another organisation''s file');
select throws_ok(
  $$ select public.set_organization_logo('20000000-0000-0000-0000-000000000001', 'orgs/20000000-0000-0000-0000-000000000001/missing.jpg') $$,
  '22023', null, '... nor a file that isn''t there');

-- Bea, a member.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000f2", "role": "authenticated"}';
select throws_ok($$ select public.rename_organization('20000000-0000-0000-0000-000000000001', 'Mía') $$, '42501', null, 'a member does not rename it');
select throws_ok($$ select public.set_organization_logo('20000000-0000-0000-0000-000000000001', null) $$, '42501', null, '... nor change its logo');
select results_eq(
  $$ select name from storage.objects where bucket_id = 'avatars' and name like 'orgs/%' $$,
  $$ values ('orgs/20000000-0000-0000-0000-000000000001/logo.jpg') $$,
  '... and sees her company''s logo, not another''s');

-- Carla, another organisation's owner.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000f3", "role": "authenticated"}';
select throws_ok($$ select public.rename_organization('20000000-0000-0000-0000-000000000001', 'Robada') $$, '42501', null, 'another organisation''s owner does not rename it');
select throws_ok($$ select public.set_organization_logo('20000000-0000-0000-0000-000000000001', null) $$, '42501', null, '... nor change its logo');
select throws_ok(
  $$ insert into storage.objects (bucket_id, name) values ('avatars', 'orgs/20000000-0000-0000-0000-000000000002/x.jpg') $$,
  '42501', null, 'nobody but the engine writes a logo');

select * from finish();
rollback;
