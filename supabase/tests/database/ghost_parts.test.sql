-- The parts a ghost can wear (ghost-creator.md): one list for everyone, read by anyone signed in and written only by
-- migrations; each part's model in the public bucket `ghost-parts`, which only the service role writes.
begin;
select plan(15);

insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000000a', 'ana@example.com');

select is((select public from storage.buckets where id = 'ghost-parts'), true, 'the parts'' bucket is public to read');

set local role anon;
select throws_ok($$ select * from public.ghost_parts $$, '42501', null, 'nobody signed out reads the list');

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select results_eq(
  $$ select part, slot, name from public.ghost_parts where part in ('beret', 'badge') order by position $$,
  $$ values ('beret', 'head', 'Boina'), ('badge', 'body', 'Acreditación') $$,
  'anyone signed in reads the parts, with their slot and name');
select is(
  (select array_agg(distinct slot order by slot) from public.ghost_parts), array['body', 'head'],
  'two slots: the neck is part of the body (20261221100000)');
select results_eq(
  $$ select part, slot from public.ghost_parts where part in ('party-hat', 'bow-tie', 'camera', 'cape') order by part $$,
  $$ values ('bow-tie', 'body'), ('camera', 'body'), ('cape', 'body'), ('party-hat', 'head') $$,
  'the second batch''s parts still in the app, each in its slot');
select is(
  (select count(*)::int from public.ghost_parts where part in ('waistcoat', 'suspenders')), 0,
  'the waistcoat and the suspenders are taken out (20261222300000)');
select is(
  (select count(*)::int from public.ghost_parts where slot = 'head' and part in ('crown', 'hard-hat', 'top-hat', 'propeller-cap',
    'mortarboard', 'visor', 'lightbulb', 'sprout', 'headset', 'hair-bob', 'hair-curls', 'hair-quiff', 'hair-spiky', 'hair-pigtails')),
  14, 'the head''s second batch, fourteen parts on the head (20261221200000)');
select results_eq(
  $$ select part, picture is not null, cardinality(picture_box) from public.ghost_parts where part in ('backpack', 'top-hat') order by part $$,
  $$ values ('backpack', false, null::int), ('top-hat', true, 4) $$,
  'each part''s picture and its box, but the backpack''s, which shows nothing from the front (20261225950000)');
select throws_ok(
  $$ insert into public.ghost_parts (part, slot, name, position, model, model_bytes) values ('tiara', 'head', 'Tiara', 999, 'tiara-0123456789ab.glb', 1) $$,
  '42501', null, 'nor adds a part');
select throws_ok($$ update public.ghost_parts set name = 'Corona' where part = 'beret' $$, '42501', null, 'nor renames one');
select throws_ok($$ delete from public.ghost_parts where part = 'beret' $$, '42501', null, 'nor takes one away');
select throws_ok(
  $$ insert into storage.objects (bucket_id, name) values ('ghost-parts', 'beret-0123456789ab.glb') $$,
  '42501', null, 'nor uploads a model to the bucket');

reset role;
select throws_ok(
  $$ insert into public.ghost_parts (part, slot, name, position, model, model_bytes) values ('tiara', 'head', 'Tiara', 999, 'beret-0123456789ab.glb', 1) $$,
  '23514', null, 'a part''s model is named after the part');
select throws_ok(
  $$ update public.ghost_parts set picture = 'beret-0123456789ab.png' where part = 'bun' $$,
  '23514', null, 'a part''s picture is named after the part');
select throws_ok(
  $$ update public.ghost_parts set picture_box = null where part = 'bun' $$,
  '23514', null, 'a picture has its box');

select * from finish();
rollback;
