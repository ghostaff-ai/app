-- A person's answers kept for good, and the keys a customer's own system reads them with
-- (20261212700000_answers_record.sql, approvals-and-autonomy.md PR 1): answering a tray item or a decision
-- writes a row, taking it back marks it undone, the sync dropping the item keeps it; members read their own
-- organisation's, of agents they may see; only an owner makes, lists or revokes a key, and nobody in the
-- app reads a key's hash.
begin;
select plan(37);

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
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Redes', 'redes', 'marketing', 'talk'),
  ('30000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'Legal', 'base', 'legal', 'none'),
  ('30000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000002', 'Taller', 'base', 'direccion', 'talk');
insert into public.trays (id, org_id, agent_id, name, title, actions, sha) values
  ('40000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'piezas', 'Piezas',
   '[{"id":"sale","label":"Que salga"},{"id":"no-sale","label":"Que no salga"}]', 's1'),
  ('40000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', 'contratos', 'Contratos',
   '[{"id":"bien","label":"Bien así"},{"id":"no","label":"No"}]', 's2');
insert into public.tray_items (id, org_id, tray_id, agent_id, item_id, position, content) values
  ('50000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'reel-1', 0, '{"title":"Reel 1"}'),
  ('50000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'reel-2', 1, '{"title":"Reel 2"}'),
  ('50000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000002', 'nda', 0, '{"title":"NDA"}');
insert into public.decisions (id, org_id, agent_id, record_id, source_path, area, kind, question, context, proposed_by, created_on) values
  ('60000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001',
   'viral', 'por-decidir/viral.yaml', 'redes', 'pieza', '¿Sale?', 'ctx', 'redes', '2026-12-12'),
  ('60000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', null,
   'regla-tono', 'por-decidir/regla-tono.yaml', 'redes', 'regla', '¿Firmas la regla?', 'ctx', 'redes', '2026-12-12');

set local role authenticated;

-- Beto, a member who talks to Redes.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select public.answer_tray_item('50000000-0000-0000-0000-000000000001', 'no-sale', '  Muy flojo  ');
select results_eq(
  $$ select source, tray, item, action, note, answered_by_name, undone_at is null from public.answers $$,
  $$ values ('tray', 'piezas', 'reel-1', 'no-sale', 'Muy flojo', 'Beto', true) $$,
  'answering a tray item keeps the answer, with who gave it');
select public.unanswer_tray_item('50000000-0000-0000-0000-000000000001');
select is((select undone_at is not null from public.answers where item = 'reel-1'), true, 'taking it back marks it undone, never deletes it');
select public.answer_tray_item('50000000-0000-0000-0000-000000000001', 'sale');
select results_eq(
  $$ select action, undone_at is null from public.answers where item = 'reel-1' order by answered_at, undone_at nulls last $$,
  $$ values ('no-sale', false), ('sale', true) $$,
  '... and answering again is a row of its own');

select public.answer_decision('60000000-0000-0000-0000-000000000001', 'ok', 'Adelante');
select results_eq(
  $$ select source, record_id, action, answer, note from public.answers where source = 'decision' $$,
  $$ values ('decision', 'viral', 'ok', 'ok', 'Adelante') $$,
  'answering a decision keeps the answer');
select public.unanswer_decision('60000000-0000-0000-0000-000000000001');
select is((select undone_at is not null from public.answers where source = 'decision'), true, '... and taking it back marks it undone');
select is((select changed_at = undone_at from public.answers where source = 'decision'), true, '... which is when it last changed');

select throws_ok($$ insert into public.answers (org_id, source, tray, item, action, answered_at)
  values ('10000000-0000-0000-0000-000000000001', 'tray', 'piezas', 'x', 'sale', now()) $$,
  '42501', null, 'nobody writes an answer but through the functions that take it');
select throws_ok($$ update public.answers set action = 'sale' $$, '42501', null, '... nor rewrites one');
select throws_ok($$ select public.create_answer_key('10000000-0000-0000-0000-000000000001', 'Publicador', array['decisions']) $$,
  '42501', null, 'a member cannot make a read key');
select throws_ok($$ select * from public.list_answer_keys('10000000-0000-0000-0000-000000000001') $$,
  '42501', null, '... nor list them');

-- The sync takes the item away: the answer stays.
reset role;
delete from public.tray_items where id = '50000000-0000-0000-0000-000000000001';
select is((select count(*)::int from public.answers where item = 'reel-1'), 2, 'the item leaving its tray keeps its answers');
-- An answer to Legal, an agent Beto may not see, given by its owner.
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select public.answer_tray_item('50000000-0000-0000-0000-000000000003', 'bien');
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select is((select count(*)::int from public.answers where tray = 'contratos'), 0, 'a member reads no answers of an agent hidden from them');

-- Carla, of another organisation.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select is((select count(*)::int from public.answers), 0, 'another organisation reads none of its answers');
select throws_ok($$ select public.create_answer_key('10000000-0000-0000-0000-000000000001', 'Publicador', array['decisions']) $$,
  '42501', null, '... nor makes a key to them');

-- Ana, its owner.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
create temporary table made (key text) on commit drop;
grant all on made to authenticated;
insert into made select public.create_answer_key('10000000-0000-0000-0000-000000000001', ' Publicador ',
  array['tray:30000000-0000-0000-0000-000000000001/piezas', 'decisions', 'decisions']);
select ok((select key ~ '^gak_[0-9a-f]{64}$' from made), 'an owner makes a key and sees it once');
select results_eq(
  $$ select name, scope, created_by_name, revoked_at is null from public.list_answer_keys('10000000-0000-0000-0000-000000000001') $$,
  $$ values ('Publicador', array['decisions', 'tray:30000000-0000-0000-0000-000000000001/piezas'], 'Ana', true) $$,
  '... and lists it, its scope without repeats');
select throws_ok($$ select key_hash from public.answer_keys $$, '42501', null, 'nobody in the app reads a key''s hash');
select throws_ok($$ select public.create_answer_key('10000000-0000-0000-0000-000000000001', 'X', array['tray:30000000-0000-0000-0000-000000000003/piezas']) $$,
  '22023', null, 'a key never reads another organisation''s agent');
select throws_ok($$ select public.create_answer_key('10000000-0000-0000-0000-000000000001', 'X', array['everything']) $$,
  '22023', null, '... nor anything but decisions or a tray');
select throws_ok($$ select public.create_answer_key('10000000-0000-0000-0000-000000000001', 'X', array[]::text[]) $$,
  '22023', null, '... and reads something');
select throws_ok($$ select public.create_answer_key('10000000-0000-0000-0000-000000000001', '  ', array['decisions']) $$,
  '22023', null, '... and has a name');

reset role;
select is((select key_hash from public.answer_keys), (select encode(sha256(convert_to(key, 'UTF8')), 'hex') from made),
  'only the key''s sha-256 is kept');
set local role authenticated;

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select throws_ok($$ select public.revoke_answer_key((select id from public.list_answer_keys('10000000-0000-0000-0000-000000000001') limit 1)) $$,
  '42501', null, 'another organisation''s owner cannot revoke it');
reset role;
create temporary table ids (id uuid) on commit drop;
grant all on ids to authenticated;
insert into ids select id from public.answer_keys;
set local role authenticated;
select throws_ok($$ select public.revoke_answer_key((select id from ids)) $$, '42501', null, '... even knowing its id');
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select throws_ok($$ select public.revoke_answer_key((select id from ids)) $$, '42501', null, 'a member of its own organisation cannot revoke it');
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select public.revoke_answer_key((select id from ids));
select is((select revoked_at is not null from public.list_answer_keys('10000000-0000-0000-0000-000000000001')), true, 'its owner revokes it');

-- A rule keeps the text its person signed.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select public.answer_decision('60000000-0000-0000-0000-000000000002', 'ok', null, 'Nunca damos la solución');
select is((select answer_text from public.answers where record_id = 'regla-tono'), 'Nunca damos la solución', 'a signed rule keeps its text');
select is((select count(*)::int from public.answers where record_id = 'regla-tono'), 1, '... and a decision with no agent is every member''s');

set local role anon;
select throws_ok($$ select public.create_answer_key('10000000-0000-0000-0000-000000000001', 'X', array['decisions']) $$, '42501', null, 'anon cannot make a key');
select throws_ok($$ select public.revoke_answer_key((select id from ids)) $$, '42501', null, '... nor revoke one');
select throws_ok($$ select * from public.list_answer_keys('10000000-0000-0000-0000-000000000001') $$, '42501', null, '... nor list them');

-- Redes is removed: its tray answers are nobody's in the app, not every member's.
reset role;
delete from public.agents where id = '30000000-0000-0000-0000-000000000001';
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select is((select count(*)::int from public.answers where source = 'tray'), 0, 'a removed agent''s tray answers are read by no member');

-- What was on the rows before answers existed is brought in once.
reset role;
insert into public.tray_items (org_id, tray_id, agent_id, item_id, position, content, answer, answered_by, answered_by_name, answered_at) values
  ('10000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000002', 'otro', 1,
   '{"title":"Otro"}', 'bien', '00000000-0000-0000-0000-00000000000a', 'Ana', now() - interval '1 day');
insert into public.decisions (org_id, record_id, source_path, area, kind, question, context, proposed_by, created_on,
  answer, answered_by, answered_by_name, answered_at, answer_source, answer_text) values
  ('10000000-0000-0000-0000-000000000001', 'vieja', 'por-decidir/vieja.yaml', 'redes', 'regla', '¿Vieja?', 'ctx', 'redes', '2026-12-01',
   'ok', '00000000-0000-0000-0000-00000000000a', 'Ana', now() - interval '1 day', 'app', 'La regla vieja');
select is(public.answers_backfill(), 2, 'the backfill brings in the answers on rows that answers lacks');
select is(public.answers_backfill(), 0, '... once');
select results_eq(
  $$ select source, coalesce(tray, record_id), action, answer_text from public.answers where answered_at < now() - interval '1 hour' order by source $$,
  $$ values ('decision', 'vieja', 'ok', 'La regla vieja'), ('tray', 'contratos', 'bien', null) $$,
  '... with what each said');

-- A tray where each person answers for themselves (20261219000000_tray_answers_per_person.sql): each
-- person's answer is kept, and taking one back marks only that one undone, even of the same moment.
insert into public.agents (id, org_id, name, ghost, department, member_default) values
  ('30000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000001', 'Producto', 'base', 'direccion', 'talk');
insert into public.trays (id, org_id, agent_id, name, title, actions, sha, each_person) values
  ('40000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000004', 'novedades', 'Novedades',
   '[{"id":"visto","label":"Visto"},{"id":"comentar","label":"Comentar"}]', 's3', true);
insert into public.tray_items (id, org_id, tray_id, agent_id, item_id, position, content) values
  ('50000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000003', '30000000-0000-0000-0000-000000000004', 'pantalla-1', 0, '{"title":"Pantalla 1"}');
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select public.answer_tray_item('50000000-0000-0000-0000-000000000004', 'visto');
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select public.answer_tray_item('50000000-0000-0000-0000-000000000004', 'comentar', 'Me gusta');
select results_eq(
  $$ select answered_by_name, action, note, undone_at is null from public.answers where tray = 'novedades' order by answered_by_name $$,
  $$ values ('Ana', 'comentar', 'Me gusta', true), ('Beto', 'visto', null, true) $$,
  'in a tray where each person answers, each person''s answer is kept, with who gave it');
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select public.unanswer_tray_item('50000000-0000-0000-0000-000000000004');
select results_eq(
  $$ select answered_by_name, undone_at is null from public.answers where tray = 'novedades' order by answered_by_name $$,
  $$ values ('Ana', true), ('Beto', false) $$,
  '... and taking one back marks only that person''s undone, even one given at the same moment');
reset role;

select * from finish();
rollback;
