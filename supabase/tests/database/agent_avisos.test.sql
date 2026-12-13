-- Avisos (20261214200000_agent_avisos.sql): whoever may talk to an agent makes one, its creator or an owner deletes
-- it, and each person switches it off for themselves. An agent fires it with `<aviso>clave</aviso>`, which is taken
-- out of its text; whoever wants it among its followers, its creator, whoever asked and whoever it names gets its
-- fixed label, at once, one push each. Another organisation's member never reads, changes or hears one.
begin;
select plan(26);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'bea@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'ola@example.com'),
  ('00000000-0000-0000-0000-00000000000d', 'dani@example.com'),
  ('00000000-0000-0000-0000-00000000000e', 'eva@example.com');

insert into public.organizations (id, slug, name) values
  ('10000000-0000-0000-0000-000000000001', 'panaderia', 'Panadería'),
  ('10000000-0000-0000-0000-000000000002', 'taller', 'Taller');

insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'member', 'Bea'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000d', 'member', 'Dani'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000e', 'member', 'Eva'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000c', 'owner', 'Ola');

-- Releaser answers to Bea: she follows it. Members talk to it by default; Eva may not see it.
insert into public.agents (id, org_id, name, ghost, department, member_default, created_by, reports_to) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Releaser', 'redes', 'marketing', 'talk',
   '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b');
insert into public.agent_access (agent_id, user_id, org_id, level) values
  ('20000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000e', '10000000-0000-0000-0000-000000000001', 'none');

insert into public.device_tokens (user_id, token, platform, bundle_id, time_zone) values
  ('00000000-0000-0000-0000-00000000000a', 'tok-ana', 'android', 'ai.ghostaff.app.dev', 'Europe/Madrid'),
  ('00000000-0000-0000-0000-00000000000b', 'tok-bea', 'android', 'ai.ghostaff.app.dev', 'Europe/Madrid'),
  ('00000000-0000-0000-0000-00000000000c', 'tok-ola', 'android', 'ai.ghostaff.app.dev', 'Europe/Madrid'),
  ('00000000-0000-0000-0000-00000000000d', 'tok-dani', 'android', 'ai.ghostaff.app.dev', 'Europe/Madrid'),
  ('00000000-0000-0000-0000-00000000000e', 'tok-eva', 'android', 'ai.ghostaff.app.dev', 'Europe/Madrid');

insert into public.threads (id, org_id, agent_id, title, kind) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'Releaser', 'agent');

insert into public.messages (id, thread_id, org_id, author_kind, author_user, author_name, parts, state) values
  ('40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001',
   'person', '00000000-0000-0000-0000-00000000000a', 'Ana', '[{"type": "text", "text": "¿Cómo va la release?"}]', 'done');

create function pg_temp.as_user(uid text) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
end;
$$;
-- Releaser says `said`, done, answering Ana or unasked; returns the message.
create function pg_temp.says(said text, asked boolean) returns uuid language plpgsql as $$
declare
  mid uuid := gen_random_uuid();
begin
  insert into public.messages (id, thread_id, org_id, author_kind, author_agent, author_name, parts, state, reply_to)
  values (mid, '30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'agent',
          '20000000-0000-0000-0000-000000000001', 'Releaser', jsonb_build_array(jsonb_build_object('type', 'text', 'text', said)), 'done',
          case when asked then '40000000-0000-0000-0000-000000000001'::uuid end);
  return mid;
end;
$$;
create function pg_temp.told(mid uuid) returns text[] language sql as $$
  select coalesce(array_agg(m.display_name || ':' || o.title || ' · ' || o.body order by m.display_name), '{}')
  from public.push_outbox o join public.memberships m on m.user_id = o.user_id and m.org_id = o.org_id
  where o.message_id = mid;
$$;

create temporary table ids (name text primary key, id uuid) on commit drop;
grant all on ids to authenticated;

-- Making and seeing one -------------------------------------------------------------------------------------------

select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
insert into ids values ('release', public.create_agent_aviso('20000000-0000-0000-0000-000000000001', 'release-publicada', 'Release publicada'));
select is((select created_by from public.agent_avisos where id = (select id from ids where name = 'release')),
  '00000000-0000-0000-0000-00000000000d'::uuid, 'a member who talks to the agent makes an aviso, as its creator');
select throws_ok($$ select public.create_agent_aviso('20000000-0000-0000-0000-000000000001', 'release-publicada', 'Otra') $$,
  '23505', null, 'a key is once per agent');
select throws_ok($$ select public.create_agent_aviso('20000000-0000-0000-0000-000000000001', 'Release Publicada', 'Otra') $$,
  '22023', null, 'a key is lowercase letters, digits and hyphens');
select throws_ok($$ select public.create_agent_aviso('20000000-0000-0000-0000-000000000001', 'larga', repeat('x', 61)) $$,
  '22023', null, 'a label is 60 characters at most');

select pg_temp.as_user('00000000-0000-0000-0000-00000000000e');
select throws_ok($$ select public.create_agent_aviso('20000000-0000-0000-0000-000000000001', 'mia', 'Mía') $$,
  '42501', null, 'a member who may not see the agent makes none');
select is((select count(*) from public.agent_avisos), 0::bigint, '... nor reads its avisos');

select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select throws_ok($$ select public.create_agent_aviso('20000000-0000-0000-0000-000000000001', 'mia', 'Mía') $$,
  '42501', null, 'another organisation''s owner makes none');
select is((select count(*) from public.agent_avisos), 0::bigint, '... reads none');
select throws_ok(format('select public.set_aviso_switch(%L, false)', (select id from ids where name = 'release')),
  '42501', null, '... switches none');
select throws_ok(format('select public.delete_agent_aviso(%L)', (select id from ids where name = 'release')),
  '42501', null, '... and deletes none');

select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select is((select label from public.agent_avisos), 'Release publicada', 'a member who sees the agent reads its avisos');
select throws_ok($$ insert into public.agent_avisos (org_id, agent_id, key, label) values
  ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'directa', 'Directa') $$,
  '42501', null, 'nobody writes the table but through its functions');
reset role;

-- Firing it -------------------------------------------------------------------------------------------------------

insert into ids values ('fired', pg_temp.says(E'La 0.50.0 está en producción.\n<aviso>release-publicada</aviso>', false));
select is((select parts->0->>'text' from public.messages where id = (select id from ids where name = 'fired')), 'La 0.50.0 está en producción.',
  'the aviso is taken out of what the agent wrote');
select is((select ping || ':' || (aviso_id = (select id from ids where name = 'release'))::text from public.messages
  where id = (select id from ids where name = 'fired')), 'aviso:true', '... and the message fires it');
select is(pg_temp.told((select id from ids where name = 'fired')),
  array['Bea:Releaser · Release publicada', 'Dani:Releaser · Release publicada'],
  'its label reaches whoever follows the agent and its creator, never the agent''s words');
select is((select count(*) from public.push_outbox where message_id = (select id from ids where name = 'fired') and send_after is not null), 0::bigint,
  '... at once, never held for the night');

select is(pg_temp.told(pg_temp.says(E'Publicada, @Eva.\n<aviso>release-publicada</aviso>\n<nivel>te_necesita</nivel>', true)),
  array['Ana:Releaser · Release publicada', 'Bea:Releaser · Release publicada', 'Dani:Releaser · Release publicada'],
  'whoever asked gets it too, one push each, the aviso''s instead of the level''s; a member who may not see the agent none');

insert into ids values ('unknown', pg_temp.says(E'Hecho.\n<aviso>no-existe</aviso>', true));
select is((select parts->0->>'text' || ' ' || ping from public.messages where id = (select id from ids where name = 'unknown')), 'Hecho. contesta',
  'an aviso the agent does not have is taken out, and the message keeps its level');
select is(pg_temp.told((select id from ids where name = 'unknown')), array['Ana:Releaser · Te ha contestado'], '... and tells as that level');

-- A person's switch -----------------------------------------------------------------------------------------------

select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select public.set_aviso_switch((select id from ids where name = 'release'), false);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.set_aviso_switch((select id from ids where name = 'release'), false);
reset role;
select is(pg_temp.told(pg_temp.says(E'Otra publicada.\n<aviso>release-publicada</aviso>', true)),
  array['Ana:Releaser · Te ha contestado', 'Dani:Releaser · Release publicada'],
  'whoever switches it off stops getting it, and still hears an answer to their own question');
select is(public.wants_push('00000000-0000-0000-0000-00000000000b', '10000000-0000-0000-0000-000000000001',
  '20000000-0000-0000-0000-000000000001', 'reply'), true, 'an aviso''s switch says nothing of the agent''s others');

select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select public.set_aviso_switch((select id from ids where name = 'release'), true);
reset role;
select is(public.wants_aviso('00000000-0000-0000-0000-00000000000b', (select id from ids where name = 'release')), true,
  'switching it on again brings it back');

insert into public.push_mutes (user_id, org_id, agent_id, kind, until) values
  ('00000000-0000-0000-0000-00000000000b', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'chat', null);
select is(public.wants_aviso('00000000-0000-0000-0000-00000000000b', (select id from ids where name = 'release')), false,
  'a silenced chat silences its agent''s avisos');

-- Deleting it -----------------------------------------------------------------------------------------------------

select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select throws_ok(format('select public.delete_agent_aviso(%L)', (select id from ids where name = 'release')),
  '42501', null, 'a member who did not make it does not delete it');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select lives_ok(format('select public.delete_agent_aviso(%L)', (select id from ids where name = 'release')), 'an owner deletes it');
reset role;
select is((select count(*) from public.push_mutes where kind = 'aviso'), 0::bigint, '... and everyone''s switch for it goes with it');

select * from finish();
rollback;
