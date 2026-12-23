-- An episode's audio (20261223980000_episode_audio_heard.sql, docs/decisions/escuchar.md): a run's episode takes
-- its audios, so no message of the chat holds them. Whoever may see the episode hears it, and nobody else; an audio
-- of the chat's folder that neither a message nor an episode names is heard by nobody.
begin;
select plan(9);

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
-- Beto may only read Productor, and doesn't see Legal.
insert into public.agents (id, org_id, name, ghost, department, member_default) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Productor', 'base', 'marketing', 'read'),
  ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'Legal', 'base', 'legal', 'none');
insert into public.threads (id, org_id, agent_id, title, created_by) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'Productor',
   '00000000-0000-0000-0000-00000000000a'),
  ('30000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', 'Legal',
   '00000000-0000-0000-0000-00000000000a');

-- La Mesa in two languages (1 and 2), Legal's episode (3), and an audio nothing names (4). No message holds any.
insert into storage.objects (bucket_id, name) values
  ('voice-notes', '10000000-0000-0000-0000-000000000001/30000000-0000-0000-0000-000000000001/40000000-0000-0000-0000-000000000001.mp3'),
  ('voice-notes', '10000000-0000-0000-0000-000000000001/30000000-0000-0000-0000-000000000001/40000000-0000-0000-0000-000000000002.mp3'),
  ('voice-notes', '10000000-0000-0000-0000-000000000001/30000000-0000-0000-0000-000000000002/40000000-0000-0000-0000-000000000003.mp3'),
  ('voice-notes', '10000000-0000-0000-0000-000000000001/30000000-0000-0000-0000-000000000001/40000000-0000-0000-0000-000000000004.mp3');
select lives_ok($$ select public.publish_episode('20000000-0000-0000-0000-000000000001', 'La Mesa', null, 'Semana 1', '2026-12-21', 'Uno',
  '[{"lang":"es","path":"10000000-0000-0000-0000-000000000001/30000000-0000-0000-0000-000000000001/40000000-0000-0000-0000-000000000001.mp3","mediaType":"audio/mpeg"},
    {"lang":"en","path":"10000000-0000-0000-0000-000000000001/30000000-0000-0000-0000-000000000001/40000000-0000-0000-0000-000000000002.mp3","mediaType":"audio/mpeg"}]') $$,
  'the engine publishes an episode in two languages');
select lives_ok($$ select public.publish_episode('20000000-0000-0000-0000-000000000002', 'Contratos', null, 'Uno', '2026-12-21', 'Uno',
  '[{"lang":"es","path":"10000000-0000-0000-0000-000000000001/30000000-0000-0000-0000-000000000002/40000000-0000-0000-0000-000000000003.mp3","mediaType":"audio/mpeg"}]') $$,
  '... and one of an agent the member may not see');

create function pg_temp.heard() returns text[] language sql as $$
  select coalesce(array_agg(right(split_part(name, '.', 1), 1) order by name), '{}') from storage.objects where bucket_id = 'voice-notes'
$$;

set local role authenticated;

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select is(pg_temp.heard(), array['1', '2', '3'], 'an owner hears every episode, though no message holds its audio, and not the audio nothing names');

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select is(pg_temp.heard(), array['1', '2'], 'a member who may only read the agent hears its episode in each language, not one of an agent they may not see');

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select is(pg_temp.heard(), '{}', 'another organisation''s owner hears none');
select is(public.can_hear_voice_note('10000000-0000-0000-0000-000000000002/30000000-0000-0000-0000-000000000001/40000000-0000-0000-0000-000000000001.mp3'),
  false, '... nor by naming the file under her own');

set local role anon;
set local request.jwt.claims = '{"role": "anon"}';
select is(pg_temp.heard(), '{}', 'signed out, none');

-- An episode deleted is heard by nobody: only it named the audio.
reset role;
delete from public.episodes where title = 'Semana 1';
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select is(pg_temp.heard(), '{}', 'a deleted episode is no longer heard');
select throws_ok(
  $$ insert into storage.objects (bucket_id, name) values
     ('voice-notes', '10000000-0000-0000-0000-000000000001/30000000-0000-0000-0000-000000000001/40000000-0000-0000-0000-000000000005.mp3') $$,
  '42501', null, 'and a person still stores no audio');

select * from finish();
rollback;
