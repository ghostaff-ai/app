-- A company's own system fires an agent's aviso (20261214400000_outside_avisos.sql): an owner's key with that aviso in
-- its scope posts in the agent's chat and tells whoever wants it, each event once; a key of another organisation, one
-- that only reads, and anyone in the app fire nothing.
begin;
select plan(19);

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
insert into public.agents (id, org_id, name, ghost, department, member_default) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Desarrollo', 'base', 'direccion', 'talk'),
  ('30000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000002', 'Taller', 'base', 'direccion', 'talk');
insert into public.agent_avisos (org_id, agent_id, key, label, created_by) values
  ('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'fallo-grave', 'Fallo grave', '00000000-0000-0000-0000-00000000000a'),
  ('10000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000003', 'fallo-grave', 'Fallo grave', '00000000-0000-0000-0000-00000000000c');
insert into public.device_tokens (token, user_id, platform, bundle_id, time_zone) values
  ('token-ana', '00000000-0000-0000-0000-00000000000a', 'android', 'ai.ghostaff', 'Europe/Madrid'),
  ('token-beto', '00000000-0000-0000-0000-00000000000b', 'android', 'ai.ghostaff', 'Europe/Madrid');

create temporary table ids (what text primary key, id uuid) on commit drop;
grant all on ids to authenticated, service_role;

-- Making the key.
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select throws_ok($$ select public.create_answer_key('10000000-0000-0000-0000-000000000001', 'X', array['aviso:30000000-0000-0000-0000-000000000001/fallo-grave']) $$,
  '42501', null, 'a member cannot make a key that fires an aviso');
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select lives_ok($$ select public.create_answer_key('10000000-0000-0000-0000-000000000001', 'Monitor', array['aviso:30000000-0000-0000-0000-000000000001/fallo-grave']) $$,
  'an owner makes one for an aviso of their agents');
select lives_ok($$ select public.create_answer_key('10000000-0000-0000-0000-000000000001', 'Lector', array['decisions']) $$, '... and one that only reads, as before');
select throws_ok($$ select public.create_answer_key('10000000-0000-0000-0000-000000000001', 'X', array['aviso:30000000-0000-0000-0000-000000000003/fallo-grave']) $$,
  '22023', null, 'never for another organisation''s agent');
select throws_ok($$ select public.create_answer_key('10000000-0000-0000-0000-000000000001', 'X', array['aviso:30000000-0000-0000-0000-000000000001/no-existe']) $$,
  '22023', null, '... nor for an aviso the agent does not have');
select throws_ok($$ select public.fire_outside_aviso(gen_random_uuid(), '30000000-0000-0000-0000-000000000001', 'fallo-grave', 'e', 'x') $$,
  '42501', 'permission denied for function fire_outside_aviso', 'nobody in the app fires one this way');
select throws_ok($$ select * from public.outside_avisos $$, '42501', null, '... nor reads the events');

reset role;
insert into ids select name, id from public.answer_keys;
set local role service_role;

-- Firing it.
insert into ids select 'first', public.fire_outside_aviso((select id from ids where what = 'Monitor'), '30000000-0000-0000-0000-000000000001', 'fallo-grave', 'crash-1',
  'Se cierra sola. <nivel>te_necesita</nivel>');
reset role;
select results_eq(
  $$ select m.org_id, m.author_agent, m.ping, m.parts->0->>'text' from public.messages m where m.id = (select id from ids where what = 'first') $$,
  $$ values ('10000000-0000-0000-0000-000000000001'::uuid, '30000000-0000-0000-0000-000000000001'::uuid, 'aviso', E'Aviso automático de «Monitor»\n\nSe cierra sola. te_necesita') $$,
  'it lands in the agent''s chat, says who sent it, and the sender sets no level');
select results_eq(
  $$ select user_id, title, body from public.push_outbox $$,
  $$ values ('00000000-0000-0000-0000-00000000000a'::uuid, 'Desarrollo', 'Fallo grave') $$,
  'whoever wants the aviso is told with its label only, and who does not follow the agent is not');

set local role service_role;
select is(public.fire_outside_aviso((select id from ids where what = 'Monitor'), '30000000-0000-0000-0000-000000000001', 'fallo-grave', 'crash-1', 'Otra vez'),
  null, 'the same event again posts nothing');
select isnt(public.fire_outside_aviso((select id from ids where what = 'Monitor'), '30000000-0000-0000-0000-000000000001', 'fallo-grave', 'crash-1-over', 'Ya no falla', true),
  null, 'a quiet one is posted');
reset role;
select is((select count(*)::int from public.messages), 2, '... one message for each event');
select is((select count(*)::int from public.push_outbox), 1, '... and the quiet one tells nobody');

-- Refusals.
set local role service_role;
select throws_ok($$ select public.fire_outside_aviso((select id from ids where what = 'Lector'), '30000000-0000-0000-0000-000000000001', 'fallo-grave', 'e2', 'x') $$,
  '42501', null, 'a key that only reads fires nothing');
select throws_ok($$ select public.fire_outside_aviso((select id from ids where what = 'Monitor'), '30000000-0000-0000-0000-000000000003', 'fallo-grave', 'e2', 'x') $$,
  '42501', null, 'a key never reaches another organisation''s agent');
select throws_ok($$ select public.fire_outside_aviso((select id from ids where what = 'Monitor'), '30000000-0000-0000-0000-000000000001', 'fallo-grave', 'e2', '  ') $$,
  '22023', null, 'an aviso says something');
reset role;
delete from public.agent_avisos where agent_id = '30000000-0000-0000-0000-000000000001';
set local role service_role;
select throws_ok($$ select public.fire_outside_aviso((select id from ids where what = 'Monitor'), '30000000-0000-0000-0000-000000000001', 'fallo-grave', 'e2', 'x') $$,
  '42501', null, 'an aviso that was deleted is fired no more');
reset role;
update public.answer_keys set revoked_at = now() where name = 'Monitor';
set local role service_role;
select throws_ok($$ select public.fire_outside_aviso((select id from ids where what = 'Monitor'), '30000000-0000-0000-0000-000000000001', 'fallo-grave', 'e3', 'x') $$,
  '42501', null, '... nor with a revoked key');
reset role;
select is((select count(*)::int from public.messages), 2, 'and nothing refused leaves a message');

select * from finish();
rollback;
