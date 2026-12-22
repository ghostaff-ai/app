-- Escuchar (20261218400000_escuchar.sql, docs/plans/ongoing/escuchar.md): whoever may see the agent reads its
-- programmes and episodes, another organisation never does; whoever may talk to it renames a programme and deletes
-- an episode; each person's place in an episode is theirs alone; only the engine writes programmes and episodes.
begin;
select plan(49);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'beto@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'carla@example.com'),
  ('00000000-0000-0000-0000-00000000000d', 'dani@example.com');
insert into public.organizations (id, slug, name) values
  ('10000000-0000-0000-0000-000000000001', 'panaderia', 'Panadería'),
  ('10000000-0000-0000-0000-000000000002', 'taller', 'Taller');
insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'member', 'Beto'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000d', 'member', 'Dani'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000c', 'owner', 'Carla');
insert into public.agents (id, org_id, name, ghost, department) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Productor', 'base', 'marketing'),
  ('30000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'Legal', 'base', 'legal'),
  ('30000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000002', 'Radio', 'redes', 'marketing');
-- Beto may only read Productor and doesn't see Legal; Dani talks to Productor.
insert into public.agent_access (org_id, agent_id, user_id, level) values
  ('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000d', 'talk'),
  ('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'read'),
  ('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000b', 'none');

insert into public.programs (id, org_id, agent_id, key, name, last_number) values
  ('40000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'la mesa', 'La Mesa', 2),
  ('40000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', 'boletín legal', 'Boletín legal', 1),
  ('40000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000003', 'la radio', 'La Radio', 1);
insert into public.episodes (id, org_id, program_id, agent_id, number, title, published_on, summary, audios) values
  ('50000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 1, 'Semana 1', '2026-12-07', 'Uno', '[{"lang":"es","path":"a/b/c.mp3","mediaType":"audio/mpeg"}]'),
  ('50000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 2, 'Semana 2', '2026-12-14', 'Dos', '[{"lang":"es","path":"a/b/d.mp3","mediaType":"audio/mpeg"}]'),
  ('50000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000002', 1, 'Contratos', '2026-12-14', 'Tres', '[{"lang":"es","path":"a/b/e.mp3","mediaType":"audio/mpeg"}]'),
  ('50000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000002', '40000000-0000-0000-0000-000000000003', '30000000-0000-0000-0000-000000000003', 1, 'Radio 1', '2026-12-14', 'Cuatro', '[{"lang":"es","path":"a/b/f.mp3","mediaType":"audio/mpeg"}]');

select throws_ok(
  $$ insert into public.programs (org_id, agent_id, key, name) values ('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000003', 'x', 'X') $$,
  '23503', null, 'a programme is always in its agent''s organisation');
select throws_ok(
  $$ insert into public.episodes (org_id, program_id, agent_id, number, title, published_on, summary, audios) values ('10000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', 9, 'X', '2026-12-01', 'x', '[{}]') $$,
  '23503', null, '... and an episode in its programme''s agent');
select throws_ok(
  $$ insert into public.episodes (org_id, program_id, agent_id, number, title, published_on, summary, audios) values ('10000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 9, 'X', '2026-12-01', 'x', '[]') $$,
  '23514', null, 'an episode has at least one audio');

-- The engine publishes: the programme made once, by its name; the same episode published again is replaced.
select is((select (public.publish_episode('30000000-0000-0000-0000-000000000001', 'Notas', null, 'Primera', '2026-12-21', 'Resumen', '[{"lang":"es","path":"10000000-0000-0000-0000-000000000001/t/a.mp3","mediaType":"audio/mpeg"}]'))->>'created'), 'true', 'the engine publishes an episode, making its programme');
select is((select (public.publish_episode('30000000-0000-0000-0000-000000000001', 'Notas', 'Una línea', 'Primera', '2026-12-21', 'Otro resumen', '[{"lang":"es","path":"10000000-0000-0000-0000-000000000001/t/b.mp3","mediaType":"audio/mpeg"}]'))->>'created'), 'false', '... and the same one again replaces it');
select is((select count(*)::int from public.programs where name = 'Notas'), 1, '... in the same programme');
select is((select summary || ' ' || (audios->0->>'path') from public.episodes where title = 'Primera'), 'Otro resumen 10000000-0000-0000-0000-000000000001/t/b.mp3', '... with its new fields');
select throws_ok(
  $$ select public.publish_episode('30000000-0000-0000-0000-000000000001', 'Notas', null, 'Ajena', '2026-12-21', 'x', '[{"lang":"es","path":"10000000-0000-0000-0000-000000000002/t/a.mp3"}]') $$,
  '22023', null, 'an episode''s audio is a file of the agent''s organisation');


-- Numbered as released, and in sections (20261222800000_episode_numbers_sections.sql).
create function pg_temp.con_secciones(list text) returns jsonb language sql as $$
  select public.publish_episode('30000000-0000-0000-0000-000000000001', 'Notas', null, 'Con partes', '2026-12-22', 'x',
    jsonb_build_array(jsonb_build_object('lang', 'es', 'path', '10000000-0000-0000-0000-000000000001/t/s.mp3', 'sections', list::jsonb)))
$$;
select is((select number from public.episodes where title = 'Primera'), 1, 'a programme''s first episode is number 1, published again too');
select lives_ok($$ select pg_temp.con_secciones('[{"name":"La mesa","topic":"Menos torneos","startMs":0},{"name":"El envite","topic":null,"startMs":412500}]') $$, 'an audio comes with its sections');
select is((select number || ' ' || (audios->0->'sections'->1->>'startMs') from public.episodes where title = 'Con partes'), '2 412500', '... kept, and the next episode is number 2');
select throws_ok($$ select pg_temp.con_secciones('[{"name":"La mesa","startMs":5}]') $$, '22023', null, 'the first section starts the audio');
select throws_ok($$ select pg_temp.con_secciones('[{"name":"La mesa","startMs":0},{"name":"El envite","startMs":0}]') $$, '22023', null, '... each starts after the last');
select throws_ok($$ select pg_temp.con_secciones('[{"startMs":0}]') $$, '22023', null, '... with a name');
select throws_ok($$ select pg_temp.con_secciones('{"name":"La mesa"}') $$, '22023', null, '... in a list');
select throws_ok(
  $$ update public.episodes set number = 1 where title = 'Con partes' $$,
  '23505', null, 'a number is one episode''s in its programme');
select lives_ok($$ update public.episodes set number = 3 - number where title in ('Primera', 'Con partes') $$, '... though one statement may number them again');
delete from public.episodes where title = 'Con partes';

set local role authenticated;

-- Beto reads Productor's programme, not Legal's nor another organisation's, and changes nothing.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select is((select array_agg(name order by name) from public.programs), array['La Mesa', 'Notas'], 'a member reads the programmes of each agent they may see, not of one they may not, nor another organisation''s');
select is((select count(*)::int from public.episodes), 3, '... and their episodes');
select throws_ok($$ select public.rename_program('40000000-0000-0000-0000-000000000001', 'Otra') $$, '42501', null, 'a member who may only read the agent does not rename its programme');
select throws_ok($$ select public.delete_episode('50000000-0000-0000-0000-000000000001') $$, '42501', null, '... nor deletes an episode');
select throws_ok($$ select public.delete_episode('50000000-0000-0000-0000-000000000003') $$, 'P0002', null, '... nor one of an agent they may not see, which they learn nothing about');
select throws_ok($$ select public.save_episode_progress('50000000-0000-0000-0000-000000000003', 10) $$, 'P0002', null, '... and keeps no place in it');
select throws_ok($$ update public.programs set name = 'X' $$, '42501', null, '... nor writes a row');
select throws_ok($$ select public.publish_episode('30000000-0000-0000-0000-000000000001', 'X', null, 'X', '2026-12-21', 'x', '[]') $$, '42501', null, '... nor publishes, which only the engine does');
select throws_ok($$ insert into public.episode_progress (user_id, episode_id, org_id) values ('00000000-0000-0000-0000-00000000000b', '50000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001') $$, '42501', null, '... nor a place, but through the function');

-- Beto keeps his place in an episode he may hear; heard stays heard.
select is((select position_ms from public.save_episode_progress('50000000-0000-0000-0000-000000000001', 61000, false, 'es')), 61000, 'a person who may read the agent keeps their place in its episode');
select is((select heard from public.save_episode_progress('50000000-0000-0000-0000-000000000001', 0, true)), true, '... marks it heard');
select is((select heard from public.save_episode_progress('50000000-0000-0000-0000-000000000001', 5000, false)), true, '... and heard stays heard');
select is((select lang from public.episode_progress where episode_id = '50000000-0000-0000-0000-000000000001'), 'es', '... with the language last chosen');
select throws_ok($$ select public.save_episode_progress('50000000-0000-0000-0000-000000000001', -1) $$, '22023', null, 'a place is 0 or more');

-- With its length (20261219100000_episode_length.sql), kept by the four-argument save that doesn't send it.
select is((select duration_ms from public.save_episode_progress('50000000-0000-0000-0000-000000000001', 7000, false, 'es', 1320000)), 1320000, 'the place is kept with the episode''s length');
select is((select duration_ms from public.save_episode_progress('50000000-0000-0000-0000-000000000001', 8000, false, 'es')), 1320000, '... which a save without it keeps');
select is((select duration_ms from public.save_episode_progress('50000000-0000-0000-0000-000000000001', 9000, false, 'es', null)), 1320000, '... as does one that does not know it yet');
select throws_ok($$ select public.save_episode_progress('50000000-0000-0000-0000-000000000001', 10, false, 'es', 0) $$, '22023', null, 'a length is more than 0');
select throws_ok($$ select public.save_episode_progress('50000000-0000-0000-0000-000000000003', 10, false, 'es', 1000) $$, 'P0002', null, 'a member keeps no place nor length in an episode of an agent they may not see');

-- Another organisation's owner sees none of it and changes none of it.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select is((select array_agg(name) from public.programs), array['La Radio'], 'another organisation''s owner reads only her own programmes');
select throws_ok($$ select public.rename_program('40000000-0000-0000-0000-000000000001', 'Mía') $$, 'P0002', null, '... renames none of another organisation''s');
select throws_ok($$ select public.save_episode_progress('50000000-0000-0000-0000-000000000001', 10) $$, 'P0002', null, '... and keeps no place in its episodes');
select throws_ok($$ select public.save_episode_progress('50000000-0000-0000-0000-000000000001', 10, false, 'es', 1000) $$, 'P0002', null, '... nor a length');

select is((select array_agg(number) from public.episodes), array[1], '... nor reads the numbers and sections of its episodes');
select throws_ok($$ update public.episodes set number = 9 $$, '42501', null, '... nor numbers any');

-- Dani doesn't see Beto's place; she renames the programme and deletes an episode.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000d", "role": "authenticated"}';
select is((select count(*)::int from public.episode_progress), 0, 'a person never reads another''s place');
select throws_ok($$ select public.rename_program('40000000-0000-0000-0000-000000000001', '   ') $$, '22023', null, 'a programme''s name is not blank');
select is((select name from public.rename_program('40000000-0000-0000-0000-000000000001', '  La Mesa de Órdago ')), 'La Mesa de Órdago', 'who may talk to the agent renames its programme');
select lives_ok($$ select public.delete_episode('50000000-0000-0000-0000-000000000002') $$, '... and deletes an episode');
select is((select count(*)::int from public.episodes where program_id = '40000000-0000-0000-0000-000000000001'), 1, '... which is gone, its programme still there');

reset role;
select is((select (public.publish_episode('30000000-0000-0000-0000-000000000001', 'La Mesa', null, 'Semana 3', '2026-12-21', 'Tres', '[{"lang":"es","path":"10000000-0000-0000-0000-000000000001/t/g.mp3"}]'))->>'programId'), '40000000-0000-0000-0000-000000000001', 'the agent''s next episode finds its programme, even renamed');
select is((select number from public.episodes where title = 'Semana 3'), 3, '... as number 3: the deleted one''s number is not given again');

select * from finish();
rollback;
