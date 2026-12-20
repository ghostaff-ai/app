-- Only an organisation's owners dress one of its agents' ghosts, through set_agent_appearance, and only with parts
-- there are, each in its own slot (invariant 1; rule 6; ghost-creator.md).
begin;
select plan(20);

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

insert into public.agents (id, org_id, name, ghost, department) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Finanzas', 'finanzas', 'finanzas'),
  ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002', 'Redes', 'redes', 'marketing');

select is((select appearance from public.agents where id = '20000000-0000-0000-0000-000000000001'), null, 'a new agent is drawn as its ghost');

set local role authenticated;

-- Ana, owner of the bakery.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select lives_ok(
  $$ select public.set_agent_appearance('20000000-0000-0000-0000-000000000001', '{"parts": {"head": "beret", "neck": "badge", "body": "pocket"}}') $$,
  'an owner dresses it');
select is(
  (select appearance from public.agents where id = '20000000-0000-0000-0000-000000000001'),
  '{"parts": {"head": "beret", "neck": "badge", "body": "pocket"}}'::jsonb,
  '... and the agent wears what she chose');
-- The first day's build sends a badge or pocket in a «chest» slot there no longer is (20261220200001).
select lives_ok(
  $$ select public.set_agent_appearance('20000000-0000-0000-0000-000000000001', '{"parts": {"head": "bun", "chest": "badge"}}') $$,
  'a badge sent in the old chest slot is taken');
select is(
  (select appearance from public.agents where id = '20000000-0000-0000-0000-000000000001'),
  '{"parts": {"head": "bun", "neck": "badge"}}'::jsonb,
  '... and stored at the neck, its own slot');
select throws_ok(
  $$ select public.set_agent_appearance('20000000-0000-0000-0000-000000000001', '{"parts": {"neck": "scarf", "chest": "badge"}}') $$,
  '22023', null, 'a badge in the old chest slot beside a scarf is two parts for the neck, refused');
select throws_ok(
  $$ select public.set_agent_appearance('20000000-0000-0000-0000-000000000001', '{"parts": {"chest": "jacket"}}') $$,
  '22023', null, 'only a badge or a pocket was ever in the chest slot');
select lives_ok(
  $$ select public.set_agent_appearance('20000000-0000-0000-0000-000000000001', '{"parts": {}}') $$,
  'the bare base ghost is an appearance too');
select throws_ok(
  $$ select public.set_agent_appearance('20000000-0000-0000-0000-000000000001', '{"parts": {"head": "crown"}}') $$,
  '22023', null, 'a part there is not is refused, not dropped');
select throws_ok(
  $$ select public.set_agent_appearance('20000000-0000-0000-0000-000000000001', '{"parts": {"neck": "beret"}}') $$,
  '22023', null, 'a part in another slot than its own is refused');
select throws_ok(
  $$ select public.set_agent_appearance('20000000-0000-0000-0000-000000000001', '{"parts": {"tail": "scarf"}}') $$,
  '22023', null, 'a slot there is not is refused');
select throws_ok(
  $$ select public.set_agent_appearance('20000000-0000-0000-0000-000000000001', '{"parts": {"head": ["beret"]}}') $$,
  '22023', null, 'a part is one name');
select throws_ok(
  $$ select public.set_agent_appearance('20000000-0000-0000-0000-000000000001', '{"parts": {}, "colour": "red"}') $$,
  '22023', null, 'nothing but parts');
select is(
  (select appearance from public.agents where id = '20000000-0000-0000-0000-000000000001'),
  '{"parts": {}}'::jsonb,
  '... so what was refused changed nothing');
select throws_ok(
  $$ select public.set_agent_appearance('20000000-0000-0000-0000-000000000002', '{"parts": {"head": "bun"}}') $$,
  '42501', null, 'an owner cannot dress another organisation''s agent');

-- Bea, a member of the bakery but not an owner.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select throws_ok(
  $$ select public.set_agent_appearance('20000000-0000-0000-0000-000000000001', '{"parts": {"head": "bun"}}') $$,
  '42501', null, 'a member who is not an owner cannot');
select throws_ok($$ update public.agents set appearance = null $$, '42501', null, 'nobody writes the column directly');
-- The list is read by everyone signed in since the parts are downloaded (20261220300000), and written by no one here.
select throws_ok($$ delete from public.ghost_parts $$, '42501', null, 'the list of parts is the migrations'', not the app''s');

-- Ana again: back to its own ghost.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select lives_ok($$ select public.set_agent_appearance('20000000-0000-0000-0000-000000000001', null) $$, 'an owner takes the clothes off');
select is((select appearance from public.agents where id = '20000000-0000-0000-0000-000000000001'), null, 'null puts its own ghost back');

select * from finish();
rollback;
