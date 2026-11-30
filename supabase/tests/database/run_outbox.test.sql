-- What a run hands over (20261128800000_agent_audio.sql, 20261130600000_run_outbox.sql):
-- the bucket takes an episode; an agent's audio in its chat is heard, and its
-- image or PDF opened, by whoever may read the chat, through the voice notes'
-- and the chat files' policies, and nobody else; a run's outbox waiting for its
-- report stays with the engine.
begin;
select plan(9);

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

-- La Mesa: Bea may only listen.
insert into public.agents (id, org_id, name, ghost, department, member_default) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'La Mesa', 'productor', 'marketing', 'read');

insert into public.threads (id, org_id, agent_id, title, created_by) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'La Mesa',
   '00000000-0000-0000-0000-00000000000a');
insert into public.messages (id, thread_id, org_id, author_kind, author_agent, author_name, parts, state) values
  ('40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'agent',
   '20000000-0000-0000-0000-000000000001', 'La Mesa',
   '[{"type": "audio", "path": "10000000-0000-0000-0000-000000000001/30000000-0000-0000-0000-000000000001/40000000-0000-0000-0000-000000000001.mp3", "mediaType": "audio/mpeg", "durationMs": null, "title": "La Mesa (ES)"}]',
   'done');
insert into storage.objects (bucket_id, name) values
  ('voice-notes', '10000000-0000-0000-0000-000000000001/30000000-0000-0000-0000-000000000001/40000000-0000-0000-0000-000000000001.mp3');
-- Its report as a picture, posted in its chat as a document.
insert into public.messages (id, thread_id, org_id, author_kind, author_agent, author_name, parts, state) values
  ('40000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'agent',
   '20000000-0000-0000-0000-000000000001', 'La Mesa',
   '[{"type": "document", "path": "10000000-0000-0000-0000-000000000001/30000000-0000-0000-0000-000000000001/40000000-0000-0000-0000-000000000002/Mapa.png", "mediaType": "image/png", "name": "Mapa.png", "size": 29, "width": 430, "height": 1800}]',
   'done');
insert into storage.objects (bucket_id, name) values
  ('documents', '10000000-0000-0000-0000-000000000001/30000000-0000-0000-0000-000000000001/40000000-0000-0000-0000-000000000002/Mapa.png');

select is((select file_size_limit from storage.buckets where id = 'voice-notes'), 26214400::bigint, 'the bucket takes 25 MB');
select ok(not has_column_privilege('authenticated', 'public.agent_runs', 'outbox', 'select'), 'a member can''t read a run''s outbox');
select ok(has_column_privilege('authenticated', 'public.agent_runs', 'state', 'select'), 'a member still reads a run''s state');

set local role authenticated;

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select is((select count(*) from storage.objects where bucket_id = 'voice-notes'), 1::bigint, 'a member who may only read the chat hears the agent''s audio');
select is((select count(*) from storage.objects where bucket_id = 'documents'), 1::bigint, 'and opens its picture');

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select is((select count(*) from storage.objects where bucket_id = 'voice-notes'), 1::bigint, 'an owner hears it');
select is((select count(*) from storage.objects where bucket_id = 'documents'), 1::bigint, 'and opens the picture');

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select is((select count(*) from storage.objects where bucket_id = 'voice-notes'), 0::bigint, 'another organisation''s member doesn''t');
select is((select count(*) from storage.objects where bucket_id = 'documents'), 0::bigint, 'nor opens the picture');

select * from finish();
rollback;
