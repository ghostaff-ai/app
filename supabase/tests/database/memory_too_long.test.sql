-- A note over the size limit keeps its row (20261201600000_memory_too_long.sql): the engine marks it
-- keeping the content it had, members read the mark, another organisation's member doesn't, and
-- nobody but the engine marks.
begin;
select plan(8);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'carla@example.com');
insert into public.organizations (id, slug, name) values
  ('10000000-0000-0000-0000-000000000001', 'panaderia', 'Panadería'),
  ('10000000-0000-0000-0000-000000000002', 'taller', 'Taller');
insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000c', 'owner', 'Carla');

insert into public.memories (org_id, store, path, content, sha, updated_by) values
  ('10000000-0000-0000-0000-000000000001', 'empresa', 'perfil.md', 'Ana lleva la panadería desde 2019.', 'corto', 'Secretaría (por Ana)');

select throws_ok(
  $$ insert into public.memories (org_id, store, path, content, sha, too_long) values ('10000000-0000-0000-0000-000000000001', 'empresa', 'a.md', '', 's', 100) $$,
  '23514', null, 'too_long is only for a file over the limit');

select public.mark_memories_too_long('10000000-0000-0000-0000-000000000001', null,
  '[{"path": "perfil.md", "sha": "largo", "too_long": 15000}, {"path": "radar.md", "sha": "r1", "too_long": 12000}]'::jsonb);

select is(
  (select row(content, sha, too_long, updated_by)::text from public.memories where path = 'perfil.md'),
  row('Ana lleva la panadería desde 2019.', 'largo', 15000, 'Secretaría (por Ana)')::text,
  'a note that grew keeps the version that fitted, with the long blob and its length');
select is(
  (select row(store, agent_id, content, sha, too_long)::text from public.memories where path = 'radar.md'),
  row('empresa', null::uuid, '', 'r1', 12000)::text,
  'a note that never fitted gets a row with no content');

select public.mark_memories_too_long('10000000-0000-0000-0000-000000000001', null,
  '[{"path": "radar.md", "sha": "r2", "too_long": 13000}]'::jsonb);
select is((select row(sha, too_long)::text from public.memories where path = 'radar.md'), row('r2', 13000)::text, 'marking again moves the blob and the length');

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select is(
  (select array_agg(path || ':' || coalesce(too_long::text, '-') order by path) from public.memories),
  array['perfil.md:15000', 'radar.md:13000'], 'a member reads which notes are too long');
select throws_ok(
  $$ select public.mark_memories_too_long('10000000-0000-0000-0000-000000000001', null, '[]'::jsonb) $$,
  '42501', null, 'marking is the engine''s');

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select is((select count(*)::int from public.memories), 0, 'another organisation sees none of it');
select throws_ok(
  $$ select public.mark_memories_too_long('10000000-0000-0000-0000-000000000001', null, '[{"path": "x.md", "sha": "x", "too_long": 20000}]'::jsonb) $$,
  '42501', null, 'nor marks another organisation''s');

select * from finish();
rollback;
