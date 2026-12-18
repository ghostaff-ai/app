-- Agents make images (20261218500000_agent_images.sql, docs/plans/ongoing/agent-images.md): an owner names the project
-- and the daily cap, a member doesn't, another organisation's never reads them; the engine alone claims a place, and
-- the cap holds by organisation and Madrid day, a failed image freeing its place.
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
insert into public.agents (id, org_id, name, ghost, department) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Productor', 'base', 'marketing'),
  ('30000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'Legal', 'base', 'legal'),
  ('30000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000002', 'Radio', 'redes', 'marketing');
insert into public.agent_access (org_id, agent_id, user_id, level) values
  ('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000b', 'none');

-- The engine claims places: the default cap is 20; with a cap of 2, the third today is refused.
select isnt(public.claim_image_generation('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'google', 'gemini-2.5-flash-image', 'Una portada', '[]'), null, 'the engine claims a place for an image');
select throws_ok(
  $$ select public.claim_image_generation('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000003', 'google', 'm', 'x', '[]') $$,
  '42501', null, 'an agent of another organisation claims no place in it');
insert into public.image_settings (org_id, daily_cap) values ('10000000-0000-0000-0000-000000000001', 2);
select isnt(public.claim_image_generation('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', 'google', 'm', 'Otra', '[]'), null, '... a second one, within the cap');
select is(public.claim_image_generation('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'google', 'm', 'La tercera', '[]'), null, 'past the day''s cap, no place');
update public.image_generations set state = 'failed' where prompt = 'Otra';
select isnt(public.claim_image_generation('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'google', 'm', 'Tras el fallo', '[]'), null, 'a failed image frees its place');
update public.image_generations set created_at = now() - interval '2 days' where prompt in ('Una portada', 'Tras el fallo');
select isnt(public.claim_image_generation('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'google', 'm', 'Otro día', '[]'), null, 'the cap counts only today');
select isnt(public.claim_image_generation('10000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000003', 'openai', 'gpt-image-1', 'Radio', '[]'), null, '... and only the organisation''s own');

set local role authenticated;

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select throws_ok($$ select public.set_image_settings('10000000-0000-0000-0000-000000000001', 'mi-proyecto', 5) $$, '42501', null, 'a member doesn''t choose how the organisation makes images');
select throws_ok($$ select public.claim_image_generation('10000000-0000-0000-0000-000000000001', null, 'google', 'm', 'x', '[]') $$, '42501', null, '... nor claims a place, which only the engine does');
select is((select array_agg(prompt order by prompt) from public.image_generations), array['Otro día', 'Tras el fallo', 'Una portada'], 'a member reads the images of the agents they see, not of one they may not');
select throws_ok($$ update public.image_settings set daily_cap = 200 $$, '42501', null, '... and writes no row');

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select is((select count(*)::int from public.image_settings where org_id = '10000000-0000-0000-0000-000000000001'), 0, 'another organisation''s owner reads nothing of its settings');
select is((select count(*)::int from public.image_generations where org_id = '10000000-0000-0000-0000-000000000001'), 0, '... nor its images');
select throws_ok($$ select public.set_image_settings('10000000-0000-0000-0000-000000000001', 'mi-proyecto', 5) $$, '42501', null, '... nor changes them');

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select throws_ok($$ select public.set_image_settings('10000000-0000-0000-0000-000000000001', 'Mi Proyecto!', 5) $$, '22023', null, 'a project id is checked');
select lives_ok($$ select public.set_image_settings('10000000-0000-0000-0000-000000000001', 'ordago-agents', 5) $$, 'an owner names the project and the cap');
select is((select project || ' ' || daily_cap from public.image_settings where org_id = '10000000-0000-0000-0000-000000000001'), 'ordago-agents 5', '... and they are kept');

select * from finish();
rollback;
