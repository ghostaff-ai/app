-- Only an organisation's owners give its agents its keys or take them away, through set_agent_keys
-- (secrets-from-the-app.md, slice 2; invariant 1). A key kept keeps its variable; a new one gets its name in
-- capitals, never one the runner keeps for itself.
begin;
select plan(17);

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

insert into public.agents (id, org_id, name, ghost, department, runner, task, model, tools, max_turns, secrets) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Productor', 'base', 'marketing', 'ghostaff',
   'Hace los vídeos', 'claude-sonnet-4-6', '{Read}', 20, '{"ELEVEN_KEY": "elevenlabs", "META": "meta-token"}'),
  ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'Comercial', 'base', 'marketing', 'chat',
   null, null, null, null, '{}'),
  ('20000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000002', 'Finanzas', 'finanzas', 'finanzas', 'ghostaff',
   'Lleva las cuentas', 'claude-sonnet-4-6', '{Read}', 20, '{}');

insert into public.org_secrets (org_id, name, label, stored_by_name, stored_at, pending_by_name, pending_at) values
  ('10000000-0000-0000-0000-000000000001', 'elevenlabs', 'ElevenLabs', 'Ana', now(), null, null),
  ('10000000-0000-0000-0000-000000000001', 'correo-gmail', 'Gmail', 'Ana', now(), null, null),
  ('10000000-0000-0000-0000-000000000001', 'google-ads', 'Google Ads', 'Ana', now(), null, null),
  ('10000000-0000-0000-0000-000000000001', 'eleven-key', 'Otra de ElevenLabs', null, null, 'Bea', now()),
  ('10000000-0000-0000-0000-000000000002', 'banco', 'Banco', 'Carla', now(), null, null);

select is(public.agent_secret_env_for('correo-gmail', '{}'), 'CORREO_GMAIL', 'a key''s variable is its name in capitals');
select is(public.agent_secret_env_for('google-ads', '{}'), 'CLAVE_GOOGLE_ADS', '... behind CLAVE_ when the runner keeps that one');
select is(public.agent_secret_env_for('eleven-key', '{ELEVEN_KEY,ELEVEN_KEY_2}'), 'ELEVEN_KEY_3', '... with a number when the agent uses it already');

set local role authenticated;

-- Ana, owner of the bakery.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select lives_ok(
  $$ select public.set_agent_keys('20000000-0000-0000-0000-000000000001', array['elevenlabs', 'correo-gmail', 'google-ads', 'correo-gmail']) $$,
  'an owner gives an agent keys and takes one away');
select is(
  (select secrets from public.agents where id = '20000000-0000-0000-0000-000000000001'),
  '{"ELEVEN_KEY": "elevenlabs", "CORREO_GMAIL": "correo-gmail", "CLAVE_GOOGLE_ADS": "google-ads"}'::jsonb,
  '... the kept one keeps its variable, each new one gets its own, the one left out is gone');
select lives_ok(
  $$ select public.set_agent_keys('20000000-0000-0000-0000-000000000001', array['elevenlabs', 'correo-gmail', 'google-ads', 'eleven-key']) $$,
  'a member''s key waiting for an owner can be given: a run gets it once approved');
select is(
  (select secrets ->> 'ELEVEN_KEY_2' from public.agents where id = '20000000-0000-0000-0000-000000000001'),
  'eleven-key', '... under a variable the agent does not use yet');
select lives_ok(
  $$ select public.set_agent_keys('20000000-0000-0000-0000-000000000001', '{}') $$,
  'an owner takes every key away');
select is((select secrets from public.agents where id = '20000000-0000-0000-0000-000000000001'), '{}'::jsonb, '... which leaves none');
select throws_ok(
  $$ select public.set_agent_keys('20000000-0000-0000-0000-000000000001', array['banco']) $$,
  '22023', null, 'never another organisation''s key');
select throws_ok(
  $$ select public.set_agent_keys('20000000-0000-0000-0000-000000000001', array['Not a key!']) $$,
  '22023', null, 'only key names');
select throws_ok(
  $$ select public.set_agent_keys('20000000-0000-0000-0000-000000000002', array['elevenlabs']) $$,
  '22023', null, 'an agent that only answers in chat gets no keys');
select throws_ok(
  $$ select public.set_agent_keys('20000000-0000-0000-0000-000000000003', '{}') $$,
  '42501', null, 'an owner cannot touch another organisation''s agent');

-- Bea, a member of the bakery.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select throws_ok(
  $$ select public.set_agent_keys('20000000-0000-0000-0000-000000000001', array['elevenlabs']) $$,
  '42501', null, 'a member cannot give an agent a key');
select throws_ok(
  $$ update public.agents set secrets = '{"X": "elevenlabs"}' $$,
  '42501', null, 'nobody writes the table directly');

-- Carla, owner of the workshop: another organisation's owner.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select throws_ok(
  $$ select public.set_agent_keys('20000000-0000-0000-0000-000000000001', array['elevenlabs']) $$,
  '42501', null, 'another organisation''s owner cannot give the bakery''s agent a key');
select is(
  (select secrets from public.agents a where a.id = '20000000-0000-0000-0000-000000000003'),
  '{}'::jsonb, 'her own agent is untouched by all of the above');

select * from finish();
rollback;
