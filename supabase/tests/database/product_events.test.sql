-- Usage data: a member records an event in their own organisation only, as a pseudonym, with
-- nothing but short identifiers; nobody reads or writes the table from the app.
begin;
select plan(13);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'carla@example.com');

insert into public.organizations (id, slug, name) values
  ('10000000-0000-0000-0000-000000000001', 'panaderia', 'Panadería'),
  ('10000000-0000-0000-0000-000000000002', 'taller', 'Taller');

insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'member', 'Ana'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000c', 'owner', 'Carla');

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';

select lives_ok(
  $$ select public.track_event('10000000-0000-0000-0000-000000000001', 'screen_viewed', '{"screen": "decisiones"}') $$,
  'a member records a visit in their organisation');
select lives_ok(
  $$ select public.track_event('10000000-0000-0000-0000-000000000001', 'screen_viewed', '{"screen": "decisiones"}') $$,
  'the same visit again within a minute is accepted ...');
do $$ begin
  perform public.track_event('10000000-0000-0000-0000-000000000001', 'widget_moved', '{"move": "archive"}') from generate_series(1, 2);
end $$;
select throws_ok(
  $$ select public.track_event('10000000-0000-0000-0000-000000000002', 'screen_viewed', '{"screen": "decisiones"}') $$,
  '42501', null, 'another organisation''s member is refused');
select throws_ok(
  $$ select public.track_event('10000000-0000-0000-0000-000000000001', 'screen_viewed', '{"screen": "Hola, esto es lo que escribí"}') $$,
  '22023', null, 'free text is refused as a value');
select throws_ok(
  $$ select public.track_event('10000000-0000-0000-0000-000000000001', 'Screen Viewed', '{}') $$,
  '22023', null, 'free text is refused as a name');
select throws_ok(
  $$ select public.track_event('10000000-0000-0000-0000-000000000001', 'screen_viewed', '{"screen": 3}') $$,
  '22023', null, 'a value is a string identifier');
select throws_ok(
  $$ select public.track_event('10000000-0000-0000-0000-000000000001', 'screen_viewed', '{"a": "x", "b": "x", "c": "x", "d": "x", "e": "x"}') $$,
  '22023', null, 'at most four attributes');
select throws_ok($$ select * from public.product_events $$, '42501', null, 'a member does not read the events');
select throws_ok(
  $$ insert into public.product_events (org_id, actor, name) values ('10000000-0000-0000-0000-000000000001', '0123456789abcdef', 'x') $$,
  '42501', null, '... nor writes them but through track_event');

reset role;
select is(
  (select count(*)::int from public.product_events where org_id = '10000000-0000-0000-0000-000000000001' and name = 'screen_viewed'),
  1, '... and recorded once');
select is(
  (select count(*)::int from public.product_events where name = 'widget_moved'), 2, '... but the same action twice is two');
select is(
  (select actor from public.product_events where org_id = '10000000-0000-0000-0000-000000000001' limit 1),
  public.usage_actor('00000000-0000-0000-0000-00000000000a'),
  'the person is their pseudonym');
select ok(
  (select actor from public.product_events where org_id = '10000000-0000-0000-0000-000000000001' limit 1) !~ 'ana|00000000',
  'which says neither their name nor their id');

select * from finish();
rollback;
