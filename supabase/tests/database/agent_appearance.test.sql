-- Only an organisation's owners dress one of its agents' ghosts, through set_agent_appearance, and only with parts
-- there are, each in its own slot (invariant 1; rule 6; ghost-creator.md).
begin;
select plan(25);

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
  $$ select public.set_agent_appearance('20000000-0000-0000-0000-000000000001', '{"parts": {"head": "beret", "body": "badge"}}') $$,
  'an owner dresses it');
select is(
  (select appearance from public.agents where id = '20000000-0000-0000-0000-000000000001'),
  '{"parts": {"head": "beret", "body": "badge"}}'::jsonb,
  '... and the agent wears what she chose');
-- Two slots since 20261221100000: a build with three still sends a neck part, refused in words that say why.
select throws_ok(
  $$ select public.set_agent_appearance('20000000-0000-0000-0000-000000000001', '{"parts": {"neck": "scarf", "body": "jacket"}}') $$,
  '22023', 'there is no neck slot any more: the neck is part of the body, one part for the head and one for the body',
  'a neck part beside a body part is refused');
select throws_ok(
  $$ select public.set_agent_appearance('20000000-0000-0000-0000-000000000001', '{"parts": {"chest": "badge"}}') $$,
  '22023', null, 'and so is the first day''s chest slot');
select is(
  (select appearance from public.agents where id = '20000000-0000-0000-0000-000000000001'),
  '{"parts": {"head": "beret", "body": "badge"}}'::jsonb,
  '... leaving the look as it was');
select lives_ok(
  $$ select public.set_agent_appearance('20000000-0000-0000-0000-000000000001', '{"parts": {}}') $$,
  'the bare base ghost is an appearance too');
select throws_ok(
  $$ select public.set_agent_appearance('20000000-0000-0000-0000-000000000001', '{"parts": {"head": "no-such-part"}}') $$,
  '22023', null, 'a part there is not is refused, not dropped');
select throws_ok(
  $$ select public.set_agent_appearance('20000000-0000-0000-0000-000000000001', '{"parts": {"body": "beret"}}') $$,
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

-- How the migration moved the looks saved with three slots (20261221100000): the body's part wins over the neck's.
reset role;
select is(public.appearance_in_two_slots('{"parts": {"head": "bun", "neck": "scarf", "body": "jacket"}}'), '{"parts": {"head": "bun", "body": "jacket"}}'::jsonb, 'a neck part beside a body part is dropped');
select is(public.appearance_in_two_slots('{"parts": {"neck": "scarf"}}'), '{"parts": {"body": "scarf"}}'::jsonb, 'a neck part alone moves to the body');
select is(public.appearance_in_two_slots('{"parts": {"head": "bun", "chest": "pocket"}}'), '{"parts": {"head": "bun", "body": "pocket"}}'::jsonb, 'and so does the first day''s chest part');
select is(public.appearance_in_two_slots('{"parts": {}}'), '{"parts": {}}'::jsonb, 'the bare base ghost stays bare');
select is(public.appearance_in_two_slots(null), null, 'its own ghost stays its own');
set local role authenticated;
select throws_ok($$ select public.appearance_in_two_slots('{"parts": {}}') $$, '42501', null, 'only the migration calls it');

-- Ana again: back to its own ghost.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select lives_ok($$ select public.set_agent_appearance('20000000-0000-0000-0000-000000000001', null) $$, 'an owner takes the clothes off');
select is((select appearance from public.agents where id = '20000000-0000-0000-0000-000000000001'), null, 'null puts its own ghost back');

select * from finish();
rollback;
