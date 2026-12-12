-- Each agent's trays (20261209950000_trays.sql, docs/plans/ongoing/sede-and-trays.md): whoever may see
-- the agent reads them, another organisation never does; whoever may talk to the agent answers an item
-- with one of its tray's actions, once; only who answered takes it back, while the agent doesn't have
-- it; and only the engine writes the rows.
begin;
select plan(25);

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
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Comercial', 'base', 'marketing'),
  ('30000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'Legal', 'base', 'legal'),
  ('30000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000002', 'Redes', 'redes', 'marketing');
-- Beto may only read Comercial and doesn't see Legal; Dani talks to Comercial.
insert into public.agent_access (org_id, agent_id, user_id, level) values
  ('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000d', 'talk'),
  ('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'read'),
  ('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000b', 'none');

insert into public.trays (id, org_id, agent_id, name, title, actions, sha) values
  ('40000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'radar', 'Radar',
   '[{"id":"embudo","label":"Al embudo"},{"id":"descartar","label":"Descartar"},{"id":"otra","label":"Otra cosa…","needsNote":true}]', 's1'),
  ('40000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', 'contratos', 'Contratos',
   '[{"id":"bien","label":"Bien así"},{"id":"corregir","label":"Corregir"}]', 's2'),
  ('40000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000003', 'piezas', 'Piezas',
   '[{"id":"bien","label":"Bien así"},{"id":"no","label":"No"}]', 's3');
insert into public.tray_items (id, org_id, tray_id, agent_id, item_id, position, content) values
  ('50000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'asesmus', 0, '{"title":"Asesmus"}'),
  ('50000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'club-norte', 1, '{"title":"Club Norte"}'),
  ('50000000-0000-0000-0000-000000000005', '10000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'club-sur', 2, '{"title":"Club Sur"}'),
  ('50000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000002', 'nda', 0, '{"title":"NDA"}'),
  ('50000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000002', '40000000-0000-0000-0000-000000000003', '30000000-0000-0000-0000-000000000003', 'reel', 0, '{"title":"Reel"}');

select throws_ok(
  $$ insert into public.trays (org_id, agent_id, name, title, actions, sha) values ('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000003', 'x', 'X', '[{"id":"a"},{"id":"b"}]', 'x') $$,
  '23503', null, 'a tray is always in its agent''s organisation');
select throws_ok(
  $$ insert into public.tray_items (org_id, tray_id, agent_id, item_id, position, content) values ('10000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', 'x', 0, '{}') $$,
  '23503', null, '... and an item in its tray''s agent');
select throws_ok(
  $$ update public.trays set actions = '[{"id":"a"}]' where id = '40000000-0000-0000-0000-000000000001' $$,
  '23514', null, 'a tray has two or three actions');

set local role authenticated;

-- Beto reads Comercial's tray, not Legal's nor another organisation's, and can't answer.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select is((select array_agg(name order by name) from public.trays), array['radar'], 'a member reads the trays of each agent they may see, not of one they may not, nor another organisation''s');
select is((select count(*)::int from public.tray_items), 3, '... and their items');
select throws_ok(
  $$ select public.answer_tray_item('50000000-0000-0000-0000-000000000001', 'embudo') $$,
  '42501', null, 'a member who may only read the agent does not answer its tray');
select throws_ok(
  $$ select public.answer_tray_item('50000000-0000-0000-0000-000000000003', 'bien') $$,
  'P0002', null, '... nor one of an agent they may not see, which they learn nothing about');
select throws_ok($$ update public.tray_items set answer = 'embudo' $$, '42501', null, '... nor writes a row');
select throws_ok($$ insert into public.trays (org_id, agent_id, name, title, actions, sha) values ('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'y', 'Y', '[{},{}]', 'y') $$, '42501', null, '... nor makes a tray');

-- Another organisation's owner sees none of it and answers none of it.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select is((select array_agg(name) from public.trays), array['piezas'], 'another organisation''s owner reads only her own trays');
select throws_ok(
  $$ select public.answer_tray_item('50000000-0000-0000-0000-000000000001', 'embudo') $$,
  'P0002', null, '... and answers none of another organisation''s items');

-- Dani answers with one of the tray's actions, once.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000d", "role": "authenticated"}';
select throws_ok(
  $$ select public.answer_tray_item('50000000-0000-0000-0000-000000000001', 'archivar') $$,
  '22023', null, 'an answer is one of the tray''s actions');
select throws_ok(
  $$ select public.answer_tray_item('50000000-0000-0000-0000-000000000001', 'embudo', repeat('x', 2001)) $$,
  '22001', null, '... with a note of a sensible length');
select is(
  (select row(answer, answer_note, answered_by_name, written_back_at is null)::text from public.answer_tray_item('50000000-0000-0000-0000-000000000001', 'embudo', '  Habla con el delegado ')),
  '(embudo,"Habla con el delegado",Dani,t)',
  'whoever may talk to the agent answers, signed with her name, waiting to be written back');
select throws_ok(
  $$ select public.answer_tray_item('50000000-0000-0000-0000-000000000001', 'descartar') $$,
  '22023', null, 'an item already answered is refused');
select throws_ok(
  $$ select public.answer_tray_item(gen_random_uuid(), 'embudo') $$,
  'P0002', null, '... and one gone from the tray too');

-- An action that asks for words (20261212500000_tray_note_action.sql) is refused bare.
select throws_ok(
  $$ select public.answer_tray_item('50000000-0000-0000-0000-000000000005', 'otra') $$,
  '22023', 'this answer needs a note', 'an action that asks for words is refused without a note');
select throws_ok(
  $$ select public.answer_tray_item('50000000-0000-0000-0000-000000000005', 'otra', '   ') $$,
  '22023', 'this answer needs a note', '... or with only spaces');
select is(
  (select row(answer, answer_note)::text from public.answer_tray_item('50000000-0000-0000-0000-000000000005', 'otra', 'Ya juegan con nosotros')),
  '(otra,"Ya juegan con nosotros")', '... and taken with one');

-- Only who answered takes it back, while the agent doesn't have it.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select throws_ok(
  $$ select public.unanswer_tray_item('50000000-0000-0000-0000-000000000001') $$,
  '42501', null, 'only who answered takes the answer back, not even an owner');
select throws_ok(
  $$ select public.unanswer_tray_item('50000000-0000-0000-0000-000000000002') $$,
  '22023', null, 'an item with no answer has none to take back');
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000d", "role": "authenticated"}';
select is(
  (select row(answer, answer_note, answered_by, answered_at)::text from public.unanswer_tray_item('50000000-0000-0000-0000-000000000001')),
  '(,,,)',
  'who answered takes it back, and the item waits again');

reset role;
update public.tray_items set answer = 'embudo', answered_by = '00000000-0000-0000-0000-00000000000d', answered_at = now(), written_back_at = now()
  where id = '50000000-0000-0000-0000-000000000002';
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000d", "role": "authenticated"}';
select throws_ok(
  $$ select public.unanswer_tray_item('50000000-0000-0000-0000-000000000002') $$,
  '22023', null, '... but not once it is in the agent''s file');

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select throws_ok(
  $$ select public.unanswer_tray_item('50000000-0000-0000-0000-000000000004') $$,
  'P0002', null, 'nobody takes back an answer in another organisation');

reset role;
select throws_ok(
  $$ update public.tray_items set answer = null where id = '50000000-0000-0000-0000-000000000002' $$,
  '23514', null, 'an item with no answer has no answer''s time nor its write-back');

select * from finish();
rollback;
